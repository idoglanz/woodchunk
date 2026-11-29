"""Who may call the MCP server, and as whom.

Descope is the authorization server: it registers MCP clients (DCR/CIMD), signs people in, asks
for consent and mints tokens for this server. Here we only verify those tokens and publish the
protected resource metadata that points clients at Descope. Locally (AUTH_MODE=dev) the same
`dev:<email>` tokens the web app uses are accepted.
"""

from __future__ import annotations

import time

from fastapi import HTTPException
from fastmcp.exceptions import ToolError
from fastmcp.server.auth import AccessToken, AuthProvider, TokenVerifier
from fastmcp.server.auth.providers.descope import DescopeProvider, _DescopeJWTVerifier
from fastmcp.server.dependencies import get_access_token

from app.auth import dev_claims, user_from_claims
from app.config import Settings, get_settings
from app.db import get_db
from app.models.user import User
from app.services import activity

READ = "woodchunk:read"
WRITE = "woodchunk:write"
SCOPES = [READ, WRITE]


class DevTokenVerifier(TokenVerifier):
    """AUTH_MODE=dev: `Bearer dev:<email>` signs in as that email with every scope, like the web app.
    `dev:<email>|read` gets the read scope only (for testing scope checks)."""

    async def verify_token(self, token: str) -> AccessToken | None:
        email, _, only = token.partition("|")
        claims = dev_claims(email)
        if claims is None:
            return None
        scopes = [READ] if only == "read" else SCOPES
        return AccessToken(token=token, client_id="dev", scopes=scopes, expires_at=int(time.time()) + 3600,
                           claims=claims)


def build_auth(s: Settings | None = None) -> AuthProvider:
    s = s or get_settings()
    if s.auth_mode == "dev":
        return DevTokenVerifier(base_url=s.public_base)
    # With a Descope MCP server configured, its tokens name this server's URL as their audience: pin
    # it, so a token minted for another MCP server in the same project is refused. Without one
    # (project-level inbound apps), tokens carry the project id. Any issuer of this project is
    # accepted (project, MCP server or tenant form), as FastMCP's own Descope verifier does.
    audience = s.mcp_url if s.descope_mcp_config_url else s.descope_project_id
    verifier = _DescopeJWTVerifier(
        descope_base_url="https://api.descope.com", project_id=s.descope_project_id,
        jwks_uri=f"https://api.descope.com/{s.descope_project_id}/.well-known/jwks.json",
        issuer=s.mcp_config_url.removesuffix("/.well-known/openid-configuration"),
        audience=audience, algorithm="RS256",
    )
    # offline_access lets clients refresh their token instead of signing in again.
    return DescopeProvider(config_url=s.mcp_config_url, base_url=s.public_base, scopes_supported=[*SCOPES, "offline_access"],
                           resource_name="Woodchunk", token_verifier=verifier)


async def caller() -> User:
    """The Woodchunk user behind this request's token. Our users are keyed by their Descope id (the
    token's `sub`), so a person who has signed in to the web app is found directly."""
    token = get_access_token()
    if token is None:
        raise ToolError("Not signed in.")
    c = token.claims or {}
    sub, email = str(c.get("sub") or ""), str(c.get("email") or "").lower()
    if email:
        try:
            user = await user_from_claims({"sub": sub or email, "email": email, "name": str(c.get("name") or "")})
        except HTTPException as e:
            raise ToolError(e.detail) from e
        return user
    doc = await get_db().users.find_one({"_id": sub}) if sub else None
    if doc is None:
        raise ToolError("Sign in to Woodchunk once with this account, then try again.")
    user = User.from_mongo(doc)
    activity.seen(user.id)
    return user
