"""The Woodchunk MCP server, served by the API at /mcp (see server.py)."""

from app.mcp import tools  # noqa: F401 - registers the tools
from app.mcp.server import mcp

# Stateless and plain JSON: any instance can answer any request, and no long-lived streams to keep.
mcp_app = mcp.http_app(path="/mcp", stateless_http=True, json_response=True)

__all__ = ["mcp", "mcp_app"]
