import base64
import argparse
import getpass
import secrets
from pathlib import Path
from urllib.parse import quote

from auth import hash_password
from config import ENV_FILE
from schemas import validate_email_address

MIN_ADMIN_PASSWORD_LENGTH = 14
ADMIN_KEYS = {
    "SMARTTRANSIT_ADMIN_EMAIL",
    "SMARTTRANSIT_ADMIN_PASSWORD_HASH",
    "SMARTTRANSIT_ADMIN_TOTP_SECRET",
}


def update_admin_environment(email: str, password_hash: str, totp_secret: str) -> None:
    existing_lines = ENV_FILE.read_text(encoding="utf-8").splitlines()
    updated_lines = []
    replaced = set()
    for line in existing_lines:
        key = line.partition("=")[0].strip()
        if key in ADMIN_KEYS:
            if key not in replaced:
                values = {
                    "SMARTTRANSIT_ADMIN_EMAIL": email,
                    "SMARTTRANSIT_ADMIN_PASSWORD_HASH": password_hash,
                    "SMARTTRANSIT_ADMIN_TOTP_SECRET": totp_secret,
                }
                value = values[key]
                updated_lines.append(f"{key}={value}")
                replaced.add(key)
        else:
            updated_lines.append(line)
    for key in ADMIN_KEYS - replaced:
        values = {
            "SMARTTRANSIT_ADMIN_EMAIL": email,
            "SMARTTRANSIT_ADMIN_PASSWORD_HASH": password_hash,
            "SMARTTRANSIT_ADMIN_TOTP_SECRET": totp_secret,
        }
        updated_lines.append(f"{key}={values[key]}")
    ENV_FILE.write_text("\n".join(updated_lines) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Set the SmartTransit admin login in the local .env file."
    )
    parser.add_argument("--email", default="admin@example.com")
    args = parser.parse_args()
    try:
        email = validate_email_address(args.email)
    except ValueError as exc:
        raise SystemExit(str(exc)) from exc

    password = getpass.getpass(
        f"Choose a private admin password (at least {MIN_ADMIN_PASSWORD_LENGTH} characters): "
    )
    if len(password) < MIN_ADMIN_PASSWORD_LENGTH or len(password) > 128:
        raise SystemExit(
            f"Admin password must be between {MIN_ADMIN_PASSWORD_LENGTH} and 128 characters."
        )
    if password != getpass.getpass("Confirm admin password: "):
        raise SystemExit("Passwords do not match.")

    totp_secret = base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")
    update_admin_environment(email, hash_password(password), totp_secret)
    issuer = quote("SmartTransit Admin")
    account = quote(email)
    provisioning_uri = (
        f"otpauth://totp/{issuer}:{account}?secret={totp_secret}"
        f"&issuer={issuer}&algorithm=SHA1&digits=6&period=30"
    )
    print(f"Admin login configured for {email}. The password is stored as a hash.")
    print("Add this authenticator URI to an RFC 6238 TOTP app before restarting:")
    print(provisioning_uri)
    print("Restart the SmartTransit server before signing in at /admin.")


if __name__ == "__main__":
    main()
