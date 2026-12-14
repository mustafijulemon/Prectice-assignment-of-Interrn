import base64
import binascii
import hashlib
import hmac
import logging
import os
import smtplib
import struct
import time
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from uuid import UUID

from fastapi import HTTPException, Request, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from auth import TOKEN_SECRET

LOGGER = logging.getLogger(__name__)
LOCKOUT_ATTEMPTS = 3
LOCKOUT_SECONDS = 15 * 60
RESET_TOKEN_SECONDS = 30 * 60


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _database_datetime(value: datetime | str) -> datetime:
    if isinstance(value, datetime):
        return value.replace(tzinfo=None)
    return datetime.fromisoformat(value.replace("Z", "+00:00")).replace(tzinfo=None)


def _login_key(email: str, request: Request) -> str:
    client_ip = request.client.host if request.client else "unknown"
    value = f"{email.casefold()}|{client_ip}".encode("utf-8")
    return hmac.new(TOKEN_SECRET.encode("utf-8"), value, hashlib.sha256).hexdigest()


def ensure_login_allowed(db: Session, email: str, request: Request) -> str:
    key = _login_key(email, request)
    lock_clause = " FOR UPDATE" if db.bind.dialect.name == "mysql" else ""
    row = db.execute(
        text(
            "SELECT failed_attempts, locked_until FROM auth_login_attempts "
            "WHERE login_key = :login_key" + lock_clause
        ),
        {"login_key": key},
    ).mappings().first()
    now = _utcnow()
    locked_until = _database_datetime(row["locked_until"]) if row and row["locked_until"] else None
    if locked_until and locked_until > now:
        retry_after = max(1, int((locked_until - now).total_seconds()))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed sign-in attempts. Try again after the temporary lockout.",
            headers={"Retry-After": str(retry_after)},
        )
    if locked_until:
        db.execute(
            text(
                "UPDATE auth_login_attempts SET failed_attempts = 0, locked_until = NULL "
                "WHERE login_key = :login_key"
            ),
            {"login_key": key},
        )
        db.commit()
    return key


def record_login_failure(db: Session, key: str) -> None:
    lock_clause = " FOR UPDATE" if db.bind.dialect.name == "mysql" else ""
    row = db.execute(
        text(
            "SELECT failed_attempts FROM auth_login_attempts "
            "WHERE login_key = :login_key" + lock_clause
        ),
        {"login_key": key},
    ).mappings().first()
    attempts = (int(row["failed_attempts"]) if row else 0) + 1
    locked_until = (
        _utcnow() + timedelta(seconds=LOCKOUT_SECONDS)
        if attempts >= LOCKOUT_ATTEMPTS
        else None
    )
    if row:
        db.execute(
            text(
                "UPDATE auth_login_attempts SET failed_attempts = :attempts, "
                "locked_until = :locked_until WHERE login_key = :login_key"
            ),
            {"attempts": attempts, "locked_until": locked_until, "login_key": key},
        )
    else:
        try:
            db.execute(
                text(
                    "INSERT INTO auth_login_attempts "
                    "(login_key, failed_attempts, locked_until) "
                    "VALUES (:login_key, :attempts, :locked_until)"
                ),
                {"login_key": key, "attempts": attempts, "locked_until": locked_until},
            )
        except IntegrityError:
            db.rollback()
            record_login_failure(db, key)
            return
    db.commit()


def clear_login_failures(db: Session, key: str) -> None:
    db.execute(
        text(
            "UPDATE auth_login_attempts SET failed_attempts = 0, locked_until = NULL "
            "WHERE login_key = :login_key"
        ),
        {"login_key": key},
    )
    db.commit()


def totp_code(secret: str, timestamp: int | None = None) -> str:
    key = base64.b32decode(secret.upper() + "=" * (-len(secret) % 8))
    counter = int((timestamp if timestamp is not None else time.time()) // 30)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{number % 1_000_000:06d}"


def verify_totp(secret: str | None, code: str) -> bool:
    if not secret or len(code) != 6 or not code.isdigit():
        return False
    now = int(time.time())
    try:
        return any(
            hmac.compare_digest(totp_code(secret, now + offset), code)
            for offset in (-30, 0, 30)
        )
    except (binascii.Error, ValueError):
        return False


def email_delivery_configured() -> bool:
    host = os.environ.get("SMARTTRANSIT_SMTP_HOST", "").strip()
    sender = os.environ.get("SMARTTRANSIT_SMTP_FROM", "").strip()
    try:
        port = int(os.environ.get("SMARTTRANSIT_SMTP_PORT", "587"))
    except ValueError:
        return False
    return bool(host and sender and 1 <= port <= 65535)


def send_email(recipient: str, subject: str, body: str) -> None:
    if not email_delivery_configured():
        raise RuntimeError("Email delivery is not configured.")
    host = os.environ["SMARTTRANSIT_SMTP_HOST"].strip()
    sender = os.environ["SMARTTRANSIT_SMTP_FROM"].strip()
    port = int(os.environ.get("SMARTTRANSIT_SMTP_PORT", "587"))
    message = EmailMessage()
    message["From"] = sender
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)
    username = os.environ.get("SMARTTRANSIT_SMTP_USERNAME")
    password = os.environ.get("SMARTTRANSIT_SMTP_PASSWORD")
    with smtplib.SMTP(host, port, timeout=10) as smtp:
        smtp.starttls()
        if username and password:
            smtp.login(username, password)
        smtp.send_message(message)


def device_fingerprint(user_id: UUID, request: Request) -> str:
    user_agent = request.headers.get("user-agent", "unknown")[:512]
    client_device_id = request.headers.get("x-device-id", "unknown")[:128]
    value = f"{user_id}:{client_device_id}:{user_agent}".encode("utf-8")
    return hmac.new(TOKEN_SECRET.encode("utf-8"), value, hashlib.sha256).hexdigest()


def record_device_login(
    db: Session, user_id: UUID, email: str, request: Request
) -> None:
    fingerprint = device_fingerprint(user_id, request)
    known = db.execute(
        text(
            "SELECT 1 FROM auth_known_devices "
            "WHERE user_id = :user_id AND device_hash = :device_hash"
        ),
        {"user_id": user_id, "device_hash": fingerprint},
    ).first()
    if known:
        return
    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("user-agent", "Unknown browser")[:256]
    try:
        send_email(
            email,
            "New SmartTransit sign-in",
            "A new browser signed in to your SmartTransit account.\n\n"
            f"Time (UTC): {_utcnow().isoformat()}Z\n"
            f"IP address: {client_ip}\n"
            f"Browser: {user_agent}\n\n"
            "If this was not you, reset your password and contact support.",
        )
    except RuntimeError:
        LOGGER.warning("New-device sign-in notice skipped because SMTP is not configured.")
        return
    except (OSError, smtplib.SMTPException, ValueError):
        LOGGER.exception("Unable to send new-device sign-in notice.")
        return
    db.execute(
        text(
            "INSERT INTO auth_known_devices (user_id, device_hash) "
            "VALUES (:user_id, :device_hash)"
        ),
        {"user_id": user_id, "device_hash": fingerprint},
    )
    db.commit()


def password_reset_link(token: str) -> str:
    base_url = os.environ.get(
        "SMARTTRANSIT_USER_FRONTEND_URL", "http://127.0.0.1:5173"
    ).rstrip("/")
    return f"{base_url}/?reset_token={token}#login"
