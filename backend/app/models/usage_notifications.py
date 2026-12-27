import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def _gen_id() -> str:
    return str(uuid.uuid4())


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class UsageNotificationPreference(Base):
    __tablename__ = "usage_notification_preferences"
    __table_args__ = (
        UniqueConstraint("user_id", "service", name="uq_usage_notif_pref_user_service"),
        CheckConstraint(
            "service IN ('voice', 'skybeak', 'marketplace')",
            name="ck_usage_notif_pref_service",
        ),
        CheckConstraint(
            "threshold_type IN ('percent', 'absolute')",
            name="ck_usage_notif_pref_threshold_type",
        ),
        CheckConstraint(
            "warning_threshold > 0 AND critical_threshold > 0 AND critical_threshold < warning_threshold",
            name="ck_usage_notif_pref_thresholds",
        ),
        CheckConstraint(
            "threshold_type != 'percent' OR warning_threshold <= 100",
            name="ck_usage_notif_pref_percent_max",
        ),
        CheckConstraint(
            "service != 'marketplace' OR threshold_type = 'absolute'",
            name="ck_usage_notif_pref_marketplace_abs",
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_gen_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    service: Mapped[str] = mapped_column(String(24), nullable=False)
    dashboard_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    email_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    threshold_type: Mapped[str] = mapped_column(String(16), nullable=False)
    warning_threshold: Mapped[int] = mapped_column(BigInteger, nullable=False)
    critical_threshold: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )


class UsageAlertState(Base):
    __tablename__ = "usage_alert_states"
    __table_args__ = (
        CheckConstraint(
            "service IN ('voice', 'skybeak', 'marketplace')",
            name="ck_usage_alert_state_service",
        ),
        CheckConstraint(
            "severity IN ('ok', 'warning', 'critical', 'exhausted')",
            name="ck_usage_alert_state_severity",
        ),
    )

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    service: Mapped[str] = mapped_column(String(24), primary_key=True)
    severity: Mapped[str] = mapped_column(String(16), default="ok", nullable=False)
    cycle_id: Mapped[str] = mapped_column(String(36), default=_gen_id, nullable=False)
    evaluated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    transitioned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )


class UsageNotificationDelivery(Base):
    __tablename__ = "usage_notification_deliveries"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "service",
            "cycle_id",
            "severity",
            name="uq_usage_notif_delivery_cycle_sev",
        ),
        CheckConstraint(
            "service IN ('voice', 'skybeak', 'marketplace')",
            name="ck_usage_notif_delivery_service",
        ),
        CheckConstraint(
            "severity IN ('warning', 'critical', 'exhausted')",
            name="ck_usage_notif_delivery_severity",
        ),
        CheckConstraint(
            "status IN ('pending', 'claimed', 'sent', 'failed', 'cancelled')",
            name="ck_usage_notif_delivery_status",
        ),
        Index("ix_usage_deliveries_status_retry", "status", "next_retry_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_gen_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    service: Mapped[str] = mapped_column(String(24), nullable=False)
    cycle_id: Mapped[str] = mapped_column(String(36), nullable=False)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    next_retry_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    claimed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    message_id: Mapped[str] = mapped_column(String(255), nullable=False)
    failure_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )


class UserEmailVerification(Base):
    __tablename__ = "user_email_verifications"
    __table_args__ = (
        Index("ix_user_email_verifications_user", "user_id", "expires_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_gen_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    used_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )


class AnalyticsMetricCoverage(Base):
    __tablename__ = "analytics_metric_coverage"

    metric_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    tracking_started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, server_default=text("now()"), nullable=False
    )
    known_gaps: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utcnow,
        server_default=text("now()"),
        onupdate=_utcnow,
        nullable=False,
    )
