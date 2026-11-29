"""The Woodchunk MCP server: AI assistants (Claude, ChatGPT, Cursor…) work in a person's projects
through the same rules as the web app. Tools (app/mcp/tools.py) call the API's router functions,
never the database directly, so access checks, version checks and frame solving can't drift."""

import functools
from collections.abc import Awaitable, Callable
from typing import Any

from fastapi import HTTPException
from fastmcp import FastMCP
from fastmcp.exceptions import ToolError
from mcp.types import Icon
from pydantic import ValidationError

from app.config import get_settings
from app.mcp.auth import build_auth

INSTRUCTIONS = """\
Woodchunk plans woodworking builds: what to cut, how to cut it from stock boards and sheets with the
least waste, and what to buy.

How a project is organised:
- A project has assemblies (letters A, B, C…), each built `qty` times: "Leg frame ×2".
- An assembly has parts, labelled by letter and position: A1, A2, B1… A part is cut from a catalog
  material (`item_id`): lumber parts have a length; sheet parts (plywood, MDF) a length and a width.
  Part qty is per assembly. All sizes are millimetres.
- Hardware (screws, hinges) sits on an assembly or in the project's extras.
- An assembly can be drawn as a 3D frame (set_frame): nodes, members between them, joints. Its parts
  are then worked out from the frame (lengths, miter and bevel angles) and can't be edited directly.
- Sketches (2D drawings) are read-only here: edit them in the web app.

Working well:
- Materials: always find them with search_catalog and use the exact `id`; never invent ids.
  Search like "pine 45x95", "plywood 18", "screw 4x50".
- Typical flow: create_project → add_assembly → add_parts (several at once) → get_plan to see the
  cutting plan, cost and anything that doesn't fit → get_shopping_list.
- Every project response carries `version`; tools re-read the project themselves, so you only need
  it for replace_project_content.
- Ask before deleting things or moving a project's status (bought / cut / done change the workshop
  inventory).
"""


def api_errors[F: Callable[..., Awaitable[Any]]](fn: F) -> F:
    """The router functions raise HTTPException with a message meant for people: pass it on as the
    tool's error (other errors are masked). Validation errors become a short list of what was wrong."""

    @functools.wraps(fn)
    async def wrapper(*args, **kwargs):
        try:
            return await fn(*args, **kwargs)
        except HTTPException as e:
            raise ToolError(str(e.detail)) from e
        except ValidationError as e:
            problems = "; ".join(f"{'.'.join(str(x) for x in err['loc'])}: {err['msg']}" for err in e.errors()[:8])
            raise ToolError(f"Invalid input: {problems}") from e

    return wrapper  # type: ignore[return-value]


def _icons() -> list[Icon]:
    """Woodchunk's icon for the assistant's connector list (served by routers/site.py)."""
    base = get_settings().public_base
    return [Icon(src=f"{base}/icon.svg", mimeType="image/svg+xml", sizes=["any"]),
            Icon(src=f"{base}/icon.png", mimeType="image/png", sizes=["180x180"])]


mcp = FastMCP("Woodchunk", instructions=INSTRUCTIONS, auth=build_auth(), mask_error_details=True,
              website_url=next((u.strip() for u in get_settings().frontend_url.split(",") if u.strip()), None),
              icons=_icons())
