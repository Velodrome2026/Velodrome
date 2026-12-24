"""Password hashes for dbo.users.password.

New hashes are Argon2id, in the standard text format `$argon2id$v=19$m=...,t=...,p=...$<salt>$<hash>`
(97 characters; the column is varchar(200)). `verify_password` also accepts what the old app stored:
- werkzeug's `scrypt:<n>:<r>:<p>$<salt>$<hex>` and `pbkdf2:<hash>:<iterations>$<salt>$<hex>`;
- werkzeug's old `sha256$<salt>$<hex>` (before 2.3): HMAC-SHA256 of the password, keyed with the salt.
  Current werkzeug refuses it, which is why most old accounts couldn't sign in.

Found in the data (2026-12-24, Feature Review of 2026-12-08): most old accounts have a `sha256$` hash.
`needs_rehash` is True for every hash that isn't Argon2id with the current settings, so the app can store
a new hash after the next successful sign-in.
"""

from __future__ import annotations

import hashlib
import hmac

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from argon2.profiles import RFC_9106_LOW_MEMORY

PBKDF2_DEFAULT_ITERATIONS = 600_000  # werkzeug's default when a pbkdf2 hash names none
_ARGON2_PREFIX = "$argon2id$"
# 64 MiB, 3 passes, 4 lanes. A named profile, so a library upgrade can't change our settings.
_HASHER = PasswordHasher.from_parameters(RFC_9106_LOW_MEMORY)


def hash_password(password: str) -> str:
    """Return a new Argon2id hash of the password, with a random salt."""
    return _HASHER.hash(password)


def verify_password(stored: str | None, password: str) -> bool:
    """True if the password matches the stored hash. False for unknown or malformed formats."""
    if not stored:
        return False
    if stored.startswith(_ARGON2_PREFIX):
        try:
            return _HASHER.verify(stored, password)
        except (VerificationError, ValueError):  # wrong password; malformed or non-ASCII hash
            return False
    return _verify_werkzeug(stored, password)


def needs_rehash(stored: str | None) -> bool:
    """True unless the stored hash is a current Argon2id hash (store a new one after a successful sign-in)."""
    if not stored or not stored.startswith(_ARGON2_PREFIX):
        return True
    try:
        return _HASHER.check_needs_rehash(stored)
    except ValueError:  # malformed
        return True


def _verify_werkzeug(stored: str, password: str) -> bool:
    """Check a hash the old app stored."""
    if stored.count("$") != 2:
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


def _scrypt(password: str, salt: str, n: int, r: int, p: int) -> str:
    # werkzeug's memory limit, so its hashes are computed the same way here
    return hashlib.scrypt(password.encode(), salt=salt.encode(), n=n, r=r, p=p, maxmem=132 * n * r * p).hex()
