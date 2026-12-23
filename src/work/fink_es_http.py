"""One authentication policy for initial reads, scrolls and cleanup."""
import os
from urllib.parse import urlsplit

import requests

# Temporary compatibility: Basic auth on these HTTP endpoints is unencrypted.
_DIRECT_SITES = {"134.158.243.139:24499", "157.136.253.253:24499"}


def _request(method, url, **kwargs):
    user = os.getenv("FINK_ES_USER")
    password = os.getenv("FINK_ES_PASSWORD")
    parts = urlsplit(url)
    if parts.username is not None or not parts.hostname:
        raise ValueError("Invalid Elasticsearch endpoint")
    auth = None
    if user is not None or password is not None:
        if not user or ":" in user or not password:
            raise ValueError("Set both FINK_ES_USER and FINK_ES_PASSWORD")
        direct = parts.netloc in _DIRECT_SITES or parts.hostname == "127.0.0.1"
        if not (parts.scheme == "https" or (parts.scheme == "http" and direct)):
            raise ValueError("Unapproved endpoint for ES authentication")
        auth = (user.encode("utf-8"), password.encode("utf-8"))
    with requests.Session() as session:
        session.trust_env = False  # no implicit netrc or proxy credentials
        return session.request(method, url, auth=auth, allow_redirects=False, **kwargs)


def post(url, **kwargs):
    return _request("POST", url, **kwargs)


def get(url, **kwargs):
    return _request("GET", url, **kwargs)


def delete(url, **kwargs):
    return _request("DELETE", url, **kwargs)