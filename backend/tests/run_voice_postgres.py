"""Start an isolated loopback-only PostgreSQL cluster for the integration suite."""
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile


def main():
    with tempfile.TemporaryDirectory(prefix="cc-tests-") as folder:
        binary = Path(os.getenv("PG_BIN", r"C:\Program Files\PostgreSQL\18\bin"))
        data = Path(folder) / "cluster"
        password = secrets.token_hex(24)
        pwfile = Path(folder) / "pw"
        pwfile.write_text(password, encoding="ascii")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        subprocess.run([binary / "initdb", "-D", data, "-A", "scram-sha-256", "-U", "cc_test",
                        "--pwfile", pwfile, "--no-locale", "-E", "UTF8"], check=True)
        ctl = [binary / "pg_ctl", "-D", data, "-w"]
        subprocess.run([*ctl, "-l", Path(folder) / "server.log", "-o", f"-h 127.0.0.1 -p {port}", "start"], check=True)
        try:
            env = dict(os.environ, PGPASSWORD=password, CC_DISPOSABLE_DB="1",
                       DATABASE_URL=f"postgresql://cc_test@127.0.0.1:{port}/postgres",
                       CC_ENVIRONMENT="development", APP_PUBLIC_URL="http://localhost:8000",
                       VAPI_PRIVATE_API_KEY="", TWILIO_ACCOUNT_SID="", TWILIO_AUTH_TOKEN="")
            args = sys.argv[1:] or ["discover", "-s", "tests", "-v"]
            return subprocess.run([sys.executable, "-m", "unittest", *args],
                                  env=env, timeout=180).returncode
        finally:
            subprocess.run([*ctl, "stop", "-m", "fast"], check=True)


if __name__ == "__main__":
    sys.exit(main())
