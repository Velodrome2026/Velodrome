"""Password hashes for dbo.users.password, in werkzeug's text format, with the standard library only.

New hashes are scrypt: `scrypt:32768:8:1$<salt>$<hex>` (162 characters; the column is varchar(200)).
`verify_password` also accepts what the old app stored:
- werkzeug's `pbkdf2:<hash>:<iterations>$<salt>$<hex>` (werkzeug 2.3 and later);
- werkzeug's old `sha256$<salt>$<hex>` (before 2.3): HMAC-SHA256 of the password, keyed with the salt.
  Current werkzeug refuses it, which is why most old accounts couldn't sign in.

Found in the data (2026-12-24, Feature Review of 2026-12-08): most old accounts have a `sha256$` hash.
`needs_rehash` is True for every hash that isn't our scrypt, so the app can store a new hash after the
next successful sign-in.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import string

SCRYPT_N = 32768  # werkzeug's default cost parameters (N, r, p)
SCRYPT_R = 8
SCRYPT_P = 1
PBKDF2_DEFAULT_ITERATIONS = 600_000  # werkzeug's default when a pbkdf2 hash names none
SALT_LENGTH = 16  # characters, as werkzeug
_SALT_CHARS = string.ascii_letters + string.digits
_CURRENT_METHOD = f"scrypt:{SCRYPT_N}:{SCRYPT_R}:{SCRYPT_P}"


def hash_password(password: str) -> str:
    """Return a new scrypt hash of the password, with a random salt."""
    salt = "".join(secrets.choice(_SALT_CHARS) for _ in range(SALT_LENGTH))
    digest = _scrypt(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
    return f"{_CURRENT_METHOD}${salt}${digest}"


def verify_password(stored: str | None, password: str) -> bool:
    """True if the password matches the stored hash. False for unknown or malformed formats."""
    if not stored or stored.count("$") != 2:
        return False
    method, salt, expected = stored.split("$")
    parts = method.split(":")
    try:
        if parts[0] == "scrypt" and len(parts) == 4:
            n, r, p = (int(x) for x in parts[1:])
            actual = _scrypt(password, salt, n, r, p)
        elif parts[0] == "pbkdf2" and len(parts) in (2, 3):
            iterations = int(parts[2]) if len(parts) == 3 else PBKDF2_DEFAULT_ITERATIONS
            actual = hashlib.pbkdf2_hmac(parts[1], password.encode(), salt.encode(), iterations).hex()
        elif method == "sha256" and salt:  # werkzeug before 2.3
            actual = hmac.new(salt.encode(), password.encode(), "sha256").hexdigest()
        else:
            return False
    except ValueError:  # bad numbers, unknown hash name, scrypt parameters out of range
        return False
    # Bytes, so a corrupt stored value with non-ASCII characters gives False instead of TypeError.
    return hmac.compare_digest(actual.encode(), expected.encode())


def needs_rehash(stored: str | None) -> bool:
    """True if the stored hash isn't a current scrypt hash (store a new one after a successful sign-in)."""
    return not (stored or "").startswith(f"{_CURRENT_METHOD}$")


def _scrypt(password: str, salt: str, n: int, r: int, p: int) -> str:
    # werkzeug's memory limit, so its hashes and ours are computed the same way
    return hashlib.scrypt(password.encode(), salt=salt.encode(), n=n, r=r, p=p, maxmem=132 * n * r * p).hex()
