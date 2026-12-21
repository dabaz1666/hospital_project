import hashlib
import secrets
from typing import Any


def _hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000).hex()
    return f"{salt}${digest}"


def _verify_password(password: str, stored_hash: str) -> bool:
    if "$" not in stored_hash:
        return False
    salt, expected_digest = stored_hash.split("$", 1)
    actual_digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000).hex()
    return secrets.compare_digest(actual_digest, expected_digest)


# החלף את המילון הזמני הזה בקריאות לבסיס הנתונים / Supabase לפי המבנה הקיים אצלך
_USERS_BY_EMAIL: dict[str, dict[str, Any]] = {}


def get_user_by_email(email: str) -> dict[str, Any] | None:
    return _USERS_BY_EMAIL.get(email.strip().lower())


def create_user(email: str, password: str, full_name: str, role: str) -> dict[str, Any]:
    normalized_email = email.strip().lower()
    user = {
        "id": secrets.token_hex(8),
        "email": normalized_email,
        "full_name": full_name.strip(),
        "role": role,
        "password_hash": _hash_password(password),
    }
    _USERS_BY_EMAIL[normalized_email] = user
    return {k: v for k, v in user.items() if k != "password_hash"}


def authenticate_user(email: str, password: str) -> dict[str, Any] | None:
    user = get_user_by_email(email)
    if not user:
        return None
    if not _verify_password(password, user["password_hash"]):
        return None
    return {k: v for k, v in user.items() if k != "password_hash"}