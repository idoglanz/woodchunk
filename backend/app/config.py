from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

# Gemini free tier is quota'd per model per day, so a chain of models multiplies the
# daily budget (same approach as zizi-tripo). Ordered best-first.
DEFAULT_GEMINI_MODEL = "gemini-3.7-flash"
DEFAULT_GEMINI_FALLBACKS = "gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash,gemini-3.5-flash-lite,gemini-2.5-flash"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: Literal["development", "test", "production"] = "development"
    mongodb_uri: str = "mongodb://localhost:27018"
    database_name: str = "woodchunk"

    # "dev" accepts `Bearer dev:<email>` tokens so the app runs without a login provider.
    # Fails closed: dev sign-in (any email, no password) only when AUTH_MODE=dev is set explicitly.
    auth_mode: Literal["dev", "descope"] = "descope"
    descope_project_id: str = ""
    # The MCP server (app/mcp): this API's public address (tokens are minted for <public_url>/mcp), and
    # optionally the Descope MCP server's OpenID configuration URL (defaults to the project's).
    public_url: str = ""
    railway_public_domain: str = ""  # set by Railway; the public address when PUBLIC_URL isn't
    descope_mcp_config_url: str = ""
    admin_emails: str = ""  # comma separated; these users become admins on sign-in

    frontend_url: str = "http://localhost:3000"  # comma separated when the app has more than one address

    google_api_key: str = ""
    gemini_model: str = DEFAULT_GEMINI_MODEL
    gemini_fallbacks: str = DEFAULT_GEMINI_FALLBACKS
    ai_model_timeout_seconds: float = 25.0
    ai_total_budget_seconds: float = 75.0

    @property
    def admin_email_set(self) -> set[str]:
        return {e.strip().lower() for e in self.admin_emails.split(",") if e.strip()}

    @property
    def frontend_origins(self) -> set[str]:
        urls = {u.strip().rstrip("/") for u in self.frontend_url.split(",") if u.strip()}
        return urls | {u.replace("http://", "https://") for u in urls}

    @property
    def web_url(self) -> str:
        """The web app's main address (the first in FRONTEND_URL), for links people open."""
        return next((u.strip().rstrip("/") for u in self.frontend_url.split(",") if u.strip()), "")

    @property
    def public_base(self) -> str:
        if self.public_url:
            return self.public_url.rstrip("/")
        if self.railway_public_domain:
            return f"https://{self.railway_public_domain}"
        return "http://localhost:8000"

    @property
    def mcp_url(self) -> str:
        return self.public_base + "/mcp"

    @property
    def mcp_config_url(self) -> str:
        return self.descope_mcp_config_url or (
            f"https://api.descope.com/v1/apps/{self.descope_project_id}/.well-known/openid-configuration")

    @property
    def model_chain(self) -> list[str]:
        chain = [self.gemini_model] + [m.strip() for m in self.gemini_fallbacks.split(",") if m.strip()]
        return list(dict.fromkeys(chain))


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    # Checked here rather than in a validator so the error never echoes secrets from the environment.
    # Dev tokens let anyone sign in as any email, so a public server must never run with them.
    if s.environment == "production" and s.auth_mode != "descope":
        raise RuntimeError("ENVIRONMENT=production requires AUTH_MODE=descope")
    if s.auth_mode == "descope" and not s.descope_project_id:
        raise RuntimeError("AUTH_MODE=descope requires DESCOPE_PROJECT_ID")
    # MCP tokens name the server's public address as their audience: a wrong one locks everyone out.
    if s.environment == "production" and not s.public_base.startswith("https://"):
        raise RuntimeError("ENVIRONMENT=production requires PUBLIC_URL (https) for the MCP server")
    return s
