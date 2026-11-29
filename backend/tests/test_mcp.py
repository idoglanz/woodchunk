"""The MCP server, end to end over its HTTP endpoint with dev tokens: building a project, the rules
it shares with the API (access, versions, frames), and scope checks."""

import asyncio
import json

import httpx2
import pytest
from fastmcp import Client, FastMCP
from fastmcp.client.transports import StreamableHttpTransport
from fastmcp.exceptions import ToolError

from app.config import Settings
from app.main import app
from app.mcp import mcp_app
from app.mcp.auth import build_auth
from app.services import planner
from tests.conftest import auth


@pytest.fixture(scope="session")
async def mcp_running(database):
    """The MCP session manager runs for the whole session, in a task of its own: its task group must
    be entered and left in the same task, which a fixture's setup and teardown aren't."""
    started, stop = asyncio.Event(), asyncio.Event()

    async def run():
        async with mcp_app.lifespan(mcp_app):
            started.set()
            await stop.wait()

    task = asyncio.create_task(run())
    await started.wait()
    yield
    stop.set()
    await task


@pytest.fixture
def mcp_session(mcp_running):
    """MCP clients for any user, talking to the real app (auth middleware and all)."""
    planner.clear_cache()

    def connect(token: str) -> Client:
        def factory(headers=None, timeout=None, auth=None, **kw):
            return httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="http://test",
                                      headers=headers, timeout=timeout or 30, auth=auth, **kw)
        return Client(StreamableHttpTransport("http://test/mcp", headers={"Authorization": f"Bearer {token}"},
                                              httpx_client_factory=factory))
    return connect


async def call(client: Client, tool: str, **args):
    res = await client.call_tool(tool, args)
    if res.structured_content is not None:
        data = res.structured_content
        return data.get("result", data) if set(data) == {"result"} else data
    return json.loads(res.content[0].text) if res.content and res.content[0].text[:1] in "[{" else res.content[0].text


async def lumber(c: Client) -> dict:
    found = await call(c, "search_catalog", query="pine", kind="lumber")
    return next(it for it in found if it.get("stock_lengths_mm") and it.get("price_per_m"))


async def test_build_a_project_and_plan_it(mcp_session):
    async with mcp_session("dev:maker@test.dev") as c:
        me = await call(c, "whoami")
        assert me["email"] == "maker@test.dev"
        board = await lumber(c)
        p = await call(c, "create_project", name="Bench", description="Garden bench")
        a = await call(c, "add_assembly", project_id=p["id"], name="Legs", qty=2)
        assert a["letter"] == "A"
        added = await call(c, "add_parts", project_id=p["id"], assembly="A", parts=[
            {"name": "Leg", "item_id": board["id"], "qty": 2, "length_mm": 450},
            {"name": "Rail", "item_id": board["id"], "length_mm": 600},
        ])
        assert [x["label"] for x in added["added"]] == ["A1", "A2"]

        plan = await call(c, "get_plan", project_id=p["id"])
        assert plan["totals"]["parts"] == 6 and plan["totals"]["cost"] > 0
        cuts = [cut for lp in plan["lumber"] for pat in lp["patterns"] for cut in pat["cuts"]]
        assert any(cut.startswith("A1 ") for cut in cuts)

        await call(c, "update_part", project_id=p["id"], part="A2", length_mm=650, qty=3)
        await call(c, "remove_parts", project_id=p["id"], parts=["A1"])
        got = await call(c, "get_project", project_id=p["id"])
        parts = got["assemblies"][0]["parts"]
        assert [(x["label"], x["name"], x["qty"], x["length_mm"]) for x in parts] == [("A1", "Rail", 3, 650)]
        assert got["url"].endswith(f"/projects/{p['id']}")

        await call(c, "add_hardware", project_id=p["id"], name="Wood screw 4x50", qty=16, unit_price=0.5)
        cut_list = await call(c, "get_cut_list", project_id=p["id"])
        assert cut_list[0]["total_qty"] == 6 and cut_list[0]["cut_from"]
        shop = await call(c, "get_shopping_list", project_id=p["id"])
        assert shop["total"] > 0
        assert any(x["id"] == p["id"] for x in await call(c, "list_projects"))


async def test_clear_errors_for_wrong_input(mcp_session):
    async with mcp_session("dev:errors@test.dev") as c:
        board = await lumber(c)
        p = await call(c, "create_project", name="Errors")
        await call(c, "add_assembly", project_id=p["id"], name="Box")
        with pytest.raises(ToolError, match="No assembly 'Z'"):
            await call(c, "add_parts", project_id=p["id"], assembly="Z", parts=[{"item_id": board["id"], "length_mm": 1}])
        with pytest.raises(ToolError, match="search_catalog"):
            await call(c, "add_parts", project_id=p["id"], assembly="A", parts=[{"item_id": "nope", "length_mm": 100}])
        with pytest.raises(ToolError, match="Only sheet parts have a width"):
            await call(c, "add_parts", project_id=p["id"], assembly="A",
                       parts=[{"item_id": board["id"], "length_mm": 100, "width_mm": 50}])
        with pytest.raises(ToolError, match="No part 'A9'"):
            await call(c, "update_part", project_id=p["id"], part="A9", qty=2)
        with pytest.raises(ToolError, match="Archive the project before deleting"):
            await call(c, "delete_project", project_id=p["id"])


async def test_access_follows_the_project_members(mcp_session, client):
    async with mcp_session("dev:owner@test.dev") as owner:
        p = await call(owner, "create_project", name="Private")
        invite = await call(owner, "create_invite", project_id=p["id"], role="viewer")
    token = invite["link"].rsplit("/", 1)[1]
    r = await client.post(f"/api/invites/{token}/accept", headers=auth("viewer@test.dev"))
    assert r.status_code == 200
    async with mcp_session("dev:viewer@test.dev") as viewer:
        assert (await call(viewer, "get_project", project_id=p["id"]))["name"] == "Private"
        with pytest.raises(ToolError, match="view this project but not edit"):
            await call(viewer, "add_assembly", project_id=p["id"], name="Sneaky")
    async with mcp_session("dev:stranger@test.dev") as stranger:
        with pytest.raises(ToolError, match="Project not found"):
            await call(stranger, "get_project", project_id=p["id"])


async def test_a_frame_works_out_its_parts(mcp_session):
    async with mcp_session("dev:frames@test.dev") as c:
        board = await lumber(c)
        p = await call(c, "create_project", name="Frame")
        await call(c, "add_assembly", project_id=p["id"], name="Square")
        nodes = [{"id": n, "x": x, "y": 0, "z": z} for n, x, z in
                 (("a", 0, 0), ("b", "W", 0), ("c", "W", "H"), ("d", 0, "H"))]
        members = [{"id": f"m{i}", "a": a, "b": b, "item_id": board["id"]}
                   for i, (a, b) in enumerate((("a", "b"), ("b", "c"), ("c", "d"), ("d", "a")))]
        frame = {"params": [{"name": "W", "mm": 600}, {"name": "H", "mm": 400}], "nodes": nodes, "members": members,
                 "defaults": {"corner": "miter", "lines": "outside"}}
        res = await call(c, "set_frame", project_id=p["id"], assembly="A", frame=frame)
        parts = res["parts"]
        assert sorted(x["length_mm"] for x in parts) == [400, 600]
        assert all(x["qty"] == 2 and "45°" in x["ends"] for x in parts)
        with pytest.raises(ToolError, match="drawn as a 3D frame"):
            await call(c, "update_part", project_id=p["id"], part="A1", qty=5)


async def test_a_concurrent_save_is_retried(mcp_session, client):
    async with mcp_session("dev:race@test.dev") as c:
        p = await call(c, "create_project", name="Race")
        # Someone saves from the web app in between: the MCP edit re-reads and applies on top.
        got = (await client.get(f"/api/projects/{p['id']}", headers=auth("race@test.dev"))).json()
        got["description"] = "edited in the browser"
        assert (await client.put(f"/api/projects/{p['id']}", json=got, headers=auth("race@test.dev"))).status_code == 200
        a = await call(c, "add_assembly", project_id=p["id"], name="After")
        assert a["project_version"] == 3
        final = await call(c, "get_project", project_id=p["id"])
        assert final["description"] == "edited in the browser" and final["assemblies"][0]["name"] == "After"


async def test_write_tools_need_the_write_scope(mcp_session):
    async with mcp_session("dev:reader@test.dev|read") as c:
        names = {t.name for t in await c.list_tools()}
        assert "list_projects" in names and "create_project" not in names
        assert await call(c, "list_projects") == []
        with pytest.raises(ToolError):
            await call(c, "create_project", name="Nope")


async def test_requests_without_a_token_are_refused(client):
    r = await client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert r.status_code == 401


async def test_the_api_keeps_its_own_paths(client):
    """Only /mcp and its discovery document go to the MCP server: the API's 404s and slash redirects stay."""
    r = await client.get("/api/me/", headers=auth())
    assert r.status_code == 307 and r.headers["location"].endswith("/api/me")
    r = await client.get("/no-such-page")
    assert r.status_code == 404 and r.json() == {"detail": "Not Found"}


async def test_assistants_get_woodchunks_icon(mcp_running, client):
    """Assistants show the server's icon (MCP serverInfo) or the domain's favicon next to the connector."""
    init = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
        "protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}}}
    r = await client.post("/mcp", json=init, headers={"Authorization": "Bearer dev:icon@example.com",
                                                     "Accept": "application/json, text/event-stream"})
    info = r.json()["result"]["serverInfo"]
    assert info["name"] == "Woodchunk" and {i["mimeType"] for i in info["icons"]} == {"image/svg+xml", "image/png"}
    for path, kind in (("/favicon.ico", "image/x-icon"), ("/icon.svg", "image/svg+xml"), ("/icon.png", "image/png")):
        r = await client.get(path)
        assert r.status_code == 200 and r.headers["content-type"].startswith(kind) and r.content
    r = await client.get("/")
    assert r.status_code == 200 and 'rel="icon"' in r.text and "/mcp" in r.text


async def test_descope_mode_points_clients_at_descope():
    """In production the server answers 401 with where to find its metadata, and the metadata names
    the Descope MCP server as the authorization server (no network: scopes are configured)."""
    s = Settings(auth_mode="descope", descope_project_id="P2test", public_url="https://api.example.com",
                 descope_mcp_config_url="https://api.descope.com/v1/apps/agentic/P2test/MS2abc/.well-known/openid-configuration")
    server = FastMCP("t", auth=build_auth(s))
    web = server.http_app(path="/mcp", stateless_http=True, json_response=True)
    async with web.lifespan(web), httpx2.AsyncClient(transport=httpx2.ASGITransport(app=web), base_url="http://test") as h:
        r = await h.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        assert r.status_code == 401
        assert "/.well-known/oauth-protected-resource/mcp" in r.headers["www-authenticate"]
        meta = (await h.get("/.well-known/oauth-protected-resource/mcp")).json()
    assert meta["resource"] == "https://api.example.com/mcp"
    assert meta["authorization_servers"] == ["https://api.descope.com/v1/apps/agentic/P2test/MS2abc"]
    assert meta["scopes_supported"] == ["woodchunk:read", "woodchunk:write", "offline_access"]
