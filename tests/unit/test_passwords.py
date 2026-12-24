import pytest
from argon2 import PasswordHasher

from velodrome.accounts.passwords import hash_password, needs_rehash, verify_password

# Made with werkzeug 3 (generate_password_hash), password "Test-pass-1". Not real accounts.
WERKZEUG_SCRYPT = (
    "scrypt:32768:8:1$KoefELUqVjPGctVM$0ed74c0fa22a6df486f2a6254561c163c158f45d9970f9fccee43f5b31626206"
    "ef304a9ddb763a16caa88df01eba71399e8c040c4cb01e251fa6cac3ae4adeb0"
)
WERKZEUG_PBKDF2 = (
    "pbkdf2:sha256:1000$wcV0uTdpkNiJwZh2$23a55e760b208073199acfb76b089c3b366658232e58316161bd3ed51cd06a03"
)
# Made with werkzeug 2.2.3, generate_password_hash(method="sha256"): the old app's format.
WERKZEUG_OLD_SHA256 = "sha256$B63R29jHvne44LcP$3807ee22c8e236e0880aa1885b29fc75615970395b04f09e04474824297c92ff"


def test_new_hash_verifies_and_fits_the_password_column():
    stored = hash_password("Test-pass-1")
    assert stored.startswith("$argon2id$")
    assert len(stored) <= 200  # dbo.users.password is varchar(200)
    assert verify_password(stored, "Test-pass-1")
    assert not verify_password(stored, "test-pass-1")


def test_same_password_gets_a_different_salt_each_time():
    assert hash_password("Test-pass-1") != hash_password("Test-pass-1")


def test_hashes_written_by_werkzeug_still_verify():
    assert verify_password(WERKZEUG_SCRYPT, "Test-pass-1")
    assert verify_password(WERKZEUG_PBKDF2, "Test-pass-1")
    assert not verify_password(WERKZEUG_SCRYPT, "wrong")
    assert not verify_password(WERKZEUG_PBKDF2, "wrong")


def test_the_old_apps_sha256_hashes_verify_so_old_accounts_can_sign_in():
    assert verify_password(WERKZEUG_OLD_SHA256, "Test-pass-1")
    assert not verify_password(WERKZEUG_OLD_SHA256, "wrong")


def test_only_a_current_argon2id_hash_needs_no_rehash():
    assert not needs_rehash(hash_password("Test-pass-1"))
    weaker = PasswordHasher(time_cost=1, memory_cost=8192, parallelism=1).hash("Test-pass-1")
    assert verify_password(weaker, "Test-pass-1")  # older settings still sign in
    for stored in (weaker, WERKZEUG_SCRYPT, WERKZEUG_PBKDF2, WERKZEUG_OLD_SHA256, "$argon2id$broken", None):
        assert needs_rehash(stored)


@pytest.mark.parametrize(
    "stored",
    [
        None,
        "",
        "scrubbed-no-login",  # the dev backup's marker
        "sha256$$abc",  # unsalted
        "sha1$salt$abc",
        "scrypt:32768:8:1$salt$\u00e9\u00e9",  # corrupt, non-ASCII
        "md5:1$salt$abc",
        "pbkdf2:nohash:1000$salt$abc",
        "scrypt:x:8:1$salt$abc",
        "$argon2id$broken",
        "$argon2id$v=19$m=65536,t=3,p=4$\u00e9$\u00e9",
    ],
)
def test_unknown_or_unusable_hash_never_verifies(stored):
    assert not verify_password(stored, "Test-pass-1")
