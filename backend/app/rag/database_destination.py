import ipaddress
from sqlalchemy.engine import make_url

from app.core.config import settings


def validate_database_destination(connection_uri: str) -> None:
    url = make_url(connection_uri)
    host = (url.host or "").lower()
    allowed = [entry.strip().lower() for entry in settings.SKYBEAK_DATABASE_HOSTS.split(",")]
    if (not host or not host.isascii()
            or host.startswith(".") or host.endswith(".") or ".." in host
            or any(c not in "abcdefghijklmnopqrstuvwxyz0123456789-." for c in host)):
        raise ValueError("Database host is not allowed")
    try:
        ipaddress.ip_address(host.strip("[]"))
    except ValueError:
        pass
    else:
        raise ValueError("Database host is not allowed")
    if not any(
        host == rule or (rule.startswith("*.") and host.endswith(rule[1:]) and len(host) > len(rule) - 1)
        for rule in allowed if rule
    ):
        raise ValueError("Database host is not allowed")
    if url.drivername not in {"postgres", "postgresql", "postgresql+asyncpg",
                              "postgresql+psycopg2", "mysql", "mysql+pymysql"}:
        raise ValueError("Unsupported database driver")
    if set(url.query) - {"sslmode", "channel_binding"}:
        raise ValueError("Unsupported database connection parameters")
    if connection_uri.count("@") != 1 or "#" in connection_uri or chr(92) in connection_uri:
        raise ValueError("Encode special characters in database credentials")
