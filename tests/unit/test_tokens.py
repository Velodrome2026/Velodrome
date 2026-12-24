import time

import jwt
import pytest

from velodrome.accounts.tokens import TOKEN_SECONDS, ExpiredTokenError, InvalidTokenError, create_token, read_token

KEY = "unit-test-signing-key-0123456789abcdef"
OTHER_KEY = "another-signing-key-0123456789abcdefgh"


def signed(claims: dict, key: str = KEY, algorithm: str = "HS256") -> str:
    return jwt.encode(claims, key, algorithm=algorithm)


def test_token_gives_back_the_user_id():
    assert read_token(create_token(7, KEY), KEY) == 7


def test_token_holds_only_the_user_id_and_the_times():
    claims = jwt.decode(create_token(7, KEY, now=1000), options={"verify_signature": False})
    assert claims == {"sub": "7", "iat": 1000, "exp": 1000 + 12 * 60 * 60}


def test_token_ends_after_twelve_hours():
    now = time.time()
    assert read_token(create_token(7, KEY, now=now - TOKEN_SECONDS + 60), KEY) == 7
    with pytest.raises(ExpiredTokenError):
        read_token(create_token(7, KEY, now=now - TOKEN_SECONDS - 1), KEY)


def test_a_token_that_is_not_ours_is_invalid_and_not_expired():
    later = int(time.time()) + 60
    header, payload, signature = create_token(7, KEY).split(".")
    changed = signed({"sub": "1", "exp": later}, OTHER_KEY).split(".")[1]
    bad = [
        "",
        "abc",
        "\u00e9.\u00e9.\u00e9",
        f"{header}.{changed}.{signature}",
        create_token(7, OTHER_KEY),
        create_token(7, OTHER_KEY, now=0),  # expired too, but not signed by us
        signed({"sub": "7", "exp": later}, key=None, algorithm="none"),
        signed({"sub": "7", "exp": later}, key=KEY * 2, algorithm="HS512"),
        signed({"sub": "7"}),  # never ends
        signed({"exp": later}),
        signed({"sub": "seven", "exp": later}),
    ]
    for token in bad:
        with pytest.raises(InvalidTokenError) as error:
            read_token(token, KEY)
        assert not isinstance(error.value, ExpiredTokenError)
