"""Salted scrypt credentials; never store or log plaintext passwords."""

import hashlib
import hmac
import secrets


def hash_password(password):
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=32768,
        r=8,
        p=3,
        maxmem=64 * 1024 * 1024,
        dklen=64,
    )
    return f"scrypt$32768$8$3${salt.hex()}${digest.hex()}"


_DUMMY_HASH = hash_password(secrets.token_urlsafe(32))


def password_matches(password, stored):
    valid = bool(stored)
    try:
        algorithm, n, r, p, salt, digest = (stored or _DUMMY_HASH).split("$")
        if (algorithm, n, r, p) != ("scrypt", "32768", "8", "3"):
            raise ValueError("Unsupported credential")
        salt, expected = bytes.fromhex(salt), bytes.fromhex(digest)
        if len(salt) != 16 or len(expected) != 64:
            raise ValueError("Invalid credential")
    except (ValueError, TypeError, AttributeError):
        valid = False
        _, _, _, _, salt, digest = _DUMMY_HASH.split("$")
        salt, expected = bytes.fromhex(salt), bytes.fromhex(digest)
    actual = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=32768,
        r=8,
        p=3,
        maxmem=64 * 1024 * 1024,
        dklen=64,
    )
    return hmac.compare_digest(actual, expected) and valid
