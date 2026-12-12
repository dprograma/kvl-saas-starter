"""Verify a Google Sign-In ID token without extra dependencies."""
import requests
from django.conf import settings

TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"


class GoogleAuthError(Exception):
    pass


def verify_id_token(id_token):
    if not settings.GOOGLE_CLIENT_ID:
        raise GoogleAuthError("Google sign-in is not configured.")
    resp = requests.get(TOKENINFO_URL, params={"id_token": id_token}, timeout=10)
    if resp.status_code != 200:
        raise GoogleAuthError("Invalid Google token.")
    info = resp.json()
    if info.get("aud") != settings.GOOGLE_CLIENT_ID:
        raise GoogleAuthError("Token was issued for another app.")
    if info.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
        raise GoogleAuthError("Invalid token issuer.")
    if str(info.get("email_verified")).lower() != "true":
        raise GoogleAuthError("Google email is not verified.")
    return {"email": info["email"].lower(), "name": info.get("name", "")}
