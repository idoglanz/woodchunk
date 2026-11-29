# Woodchunk MCP server

AI assistants (Claude, ChatGPT, Cursor, Claude Code…) can work in a person's Woodchunk projects through the MCP server the API serves at **`<API>/mcp`** (production: `https://mcp.woodchunk.zizitripo.com/mcp`, a custom domain on the backend service; DNS at GoDaddy). People find it from the **MCP** chip in the header (next to the account menu), a one-time tip on the projects page, the link in the AI panel, and Settings → Connect an AI assistant. All of them show one guide (`components/shell/connect-assistant.tsx`): the address, steps for Claude, ChatGPT, Cursor and Claude Code, and example requests.

## How it fits together
- `backend/app/mcp/`: FastMCP 4, mounted into the FastAPI app (`main.py`), stateless streamable HTTP with JSON responses.
  - `server.py`: the server and its instructions (the domain primer assistants read first).
  - `tools.py`: the tools.
  - `edits.py`: load → change → save with retries.
  - `views.py`: compact JSON outputs.
  - `auth.py`: token verification and who the caller is.
- **Tools call the API's router functions** (`routers/projects.py`, `catalog.py`, `inventory.py`), never Mongo directly. Access rules (`load_project`), version checks, the "done" lock and 3D frame derivation (`derive_all`) are therefore the web app's own.
- **Edits** go through `edits.edit()`:
  1. Read the project.
  2. Apply one semantic change.
  3. Save through `save_project`.
  4. If someone else saved in between (409), read again and re-apply, up to three times.

  Open browser tabs notice the change through `/sync`.
- **Errors:**
  - A missing assembly, part label or material, or a lumber part given a width, fails with a message that says what exists. (AI proposals in `services/proposals.py` instead quietly drop bad ops.)
  - Router `HTTPException`s become tool errors carrying the same message.
  - Other errors are masked.
- **Sketches are read-only.** They are solved in the browser (`frontend/src/lib/sketch`), so the server can't recompute them or the parts cut to sketch beams. 3D frames are solved on the server and are fully editable (`set_frame`).

## Auth (Descope)
Descope is the OAuth authorization server: it registers MCP clients (DCR / CIMD), signs people in, asks for consent and mints tokens. The MCP server only verifies tokens and serves the protected resource metadata at `/.well-known/oauth-protected-resource/mcp`, which names Descope as the authorization server. A request without a valid token gets `401` with a `www-authenticate` header pointing to it.

- **Scopes:**
  - `woodchunk:read`: the read tools
  - `woodchunk:write`: everything that changes data

  A token without write sees only the read tools.
- **The caller** is the user whose Descope id is the token's `sub` (our `users._id` is the Descope user id). If the token carries an email, it's matched or created like a web sign-in.
- **Tokens** are verified against the project's JWKS. When `DESCOPE_MCP_CONFIG_URL` is set, the audience must be this server's URL (`PUBLIC_URL/mcp`), so tokens minted for another MCP server in the project are refused. Otherwise it must be the project id.
- **Settings:**
  - `PUBLIC_URL`: `https://mcp.woodchunk.zizitripo.com` in production; defaults to `https://$RAILWAY_PUBLIC_DOMAIN` on Railway
  - frontend `NEXT_PUBLIC_MCP_URL`: the address Settings shows (defaults to the API's `/mcp`)
  - `DESCOPE_MCP_CONFIG_URL`: the MCP server's issuer + `/.well-known/openid-configuration`; defaults to the project-level one
- **Production** refuses to start without an https public address.
- **Icon:** the server's `serverInfo` lists Woodchunk's icon, and the backend serves `/favicon.ico`, `/icon.svg`, `/icon.png` and a short page at `/` (`routers/site.py`), so assistants show Woodchunk's icon rather than the parent domain's.

### Descope setup
The MCP server exists in the woodchunk Descope project as resource `RS3MmN4H3z9X0meOSPm6Nf73f5lgA` (created through the management API; issuer `https://api.descope.com/v1/apps/agentic/P32ODo4KwFKpYvE1MGCoVoSHqTBF/RS3MmN4H3z9X0meOSPm6Nf73f5lgA`).
- The scopes are **connection scopes with no values**. Clients that register themselves (DCR/CIMD) can only be granted those, plus openid, offline_access and profile/email. Declared as permission scopes, sign-in fails with `invalid_scope`.
- Login page: `https://api.descope.com/login/<project>?flow=woodchunk-mcp-consent`. That flow is a copy of Descope's built-in `inbound-apps-user-consent` (email code, Google, Microsoft, then the consent screen) with these changes:
  - a **Custom Claims** step after consent puts `email` and `name` on the token, so `caller()` can match or create the user (without it, people who never opened the web app are refused);
  - the screens say Woodchunk instead of the project's name, logo and placeholder terms.
  It must have a consent action ("Update user consent"). The app's own `woodchunk-sign-up-or-in` signs people in but never records consent, so Descope never hands the assistant a code and the connection silently fails after sign-in.
- "Always include all user authorization info" is on.

To recreate it in the console instead:
1. Agentic Identity Hub → MCP Servers → create **Woodchunk** with:
   - MCP Server URL `https://mcp.woodchunk.zizitripo.com/mcp`. It must match `PUBLIC_URL/mcp` exactly; it becomes the token audience.
   - Scopes: `woodchunk:read` (users can't decline it) and `woodchunk:write` (users can decline it, which leaves the assistant read-only).
   - MCP Client Registration: DCR on, CIMD on.
   - User consent flow: `woodchunk-mcp-consent` (see above; not the app's sign-in flow, which has no consent step).
2. Copy the server's **Issuer URL** (Connection Information) and set `DESCOPE_MCP_CONFIG_URL=<issuer>/.well-known/openid-configuration` on the backend.

## Tools
**Read:**
- `whoami`
- `list_projects`
- `get_project` (`include_raw` for frames and sketches as JSON)
- `search_catalog`
- `get_catalog_item`
- `list_templates`
- `get_plan`
- `get_shopping_list`
- `get_cut_list`
- `list_inventory`

**Write:**
- **Projects:** `create_project`, `update_project` (name, description, partial cutting settings), `duplicate_project`, `archive_project`, `delete_project`, `set_project_status`, `create_invite`
- **Assemblies:** `add_assembly`, `update_assembly`, `remove_assembly`
- **Parts:** `add_parts` (batch), `update_part`, `remove_parts`
- **Hardware:** `add_hardware`, `update_hardware`, `remove_hardware` (on an assembly or the extras)
- **3D frames:** `set_frame`, `clear_frame`
- **Anything else:** `replace_project_content`, the whole content with a version check
- **Workshop stock:** `add_inventory`, `update_inventory`, `remove_inventory`

Parts are named by label (`B2`: assembly B, second part) or id; assemblies by letter or id.

## Local testing
With `AUTH_MODE=dev`, the MCP server accepts the same `dev:<email>` tokens as the web app. Add `|read` for a read-only token.

```bash
claude mcp add --transport http woodchunk http://localhost:8000/mcp --header "Authorization: Bearer dev:you@example.com"
```

Tests: `backend/tests/test_mcp.py` drives the real HTTP endpoint with the FastMCP client and covers:
- building and planning a project
- errors
- access rules
- frames
- concurrent saves
- scopes
- Descope discovery
