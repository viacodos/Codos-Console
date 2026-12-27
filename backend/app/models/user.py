import uuid
from datetime import datetime, timezone

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, JSON, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class ServiceBalance(Base):
    """Billing supplies the opening token balance and current prepaid USD cents."""
    __tablename__ = "service_balances"
    __table_args__ = (
        CheckConstraint("opening_tokens >= 0 AND prepaid_cents >= 0"),
        CheckConstraint("opening_tokens IS NULL OR tokens_as_of IS NOT NULL"),
    )
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    opening_tokens: Mapped[int | None] = mapped_column(BigInteger)
    tokens_as_of: Mapped[datetime | None] = mapped_column(DateTime)
    prepaid_cents: Mapped[int | None] = mapped_column(BigInteger)


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('user', 'admin')", name="ck_users_role"),
        CheckConstraint("account_status IN ('active', 'suspended')", name="ck_users_status"),
        CheckConstraint("auth_provider IN ('email', 'google')", name="ck_users_provider"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    full_name: Mapped[str] = mapped_column(String(180), nullable=False)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True, nullable=False)
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    country: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    contact_number: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    auth_provider: Mapped[str] = mapped_column(String(16), default="email", nullable=False)
    google_sub: Mapped[str | None] = mapped_column(String(255), unique=True, nullable=True)
    master_api_key_prefix: Mapped[str | None] = mapped_column(String(40), nullable=True)
    master_api_key_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    role: Mapped[str] = mapped_column(String(16), default="user", nullable=False)
    account_status: Mapped[str] = mapped_column(String(16), default="active", nullable=False)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    verified_email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)


def is_email_verified(user: User) -> bool:
    return bool(
        getattr(user, "email_verified_at", None)
        and getattr(user, "verified_email", None)
        and user.verified_email.strip().lower() == (user.email or "").strip().lower()
    )


class UserServiceSubscription(Base):
    __tablename__ = "user_service_subscriptions"
    __table_args__ = (
        UniqueConstraint("user_id", "service_type", name="uq_user_service"),
        CheckConstraint("service_type IN ('skybeak', 'call_colleague')", name="ck_subscription_service"),
        CheckConstraint("status IN ('active', 'pending_billing')", name="ck_subscription_status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    service_type: Mapped[str] = mapped_column(String(32), nullable=False)
    plan: Mapped[str] = mapped_column(String(80), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="pending_billing", nullable=False)
    api_key_prefix: Mapped[str | None] = mapped_column(String(40), nullable=True)
    api_key_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)


class CallColleagueOnboardingDraft(Base):
    __tablename__ = "call_colleague_onboarding_drafts"

    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    plan: Mapped[str] = mapped_column(String(80), nullable=False)
    configuration: Mapped[dict] = mapped_column(JSON, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
