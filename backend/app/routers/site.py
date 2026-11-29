"""What a browser or an AI assistant finds at the backend's own address (mcp.woodchunk.zizitripo.com):
Woodchunk's icon and a one-line page saying what the address is for. Assistants show the domain's
favicon next to the connector, so without these they fall back to the parent domain's icon."""

from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse, HTMLResponse

from app.config import get_settings

STATIC = Path(__file__).resolve().parent.parent / "static"
CACHE = {"Cache-Control": "public, max-age=86400"}

router = APIRouter(include_in_schema=False)


@router.get("/favicon.ico")
async def favicon():
    return FileResponse(STATIC / "favicon.ico", media_type="image/x-icon", headers=CACHE)


@router.get("/icon.svg")
async def icon_svg():
    return FileResponse(STATIC / "icon.svg", media_type="image/svg+xml", headers=CACHE)


@router.get("/icon.png")
async def icon_png():
    return FileResponse(STATIC / "icon.png", media_type="image/png", headers=CACHE)


@router.get("/", response_class=HTMLResponse)
async def home():
    s = get_settings()
    web = next((u.strip().rstrip("/") for u in s.frontend_url.split(",") if u.strip()), "")
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Woodchunk</title>
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon.png">
<style>body{{font:16px/1.5 system-ui,sans-serif;max-width:36rem;margin:15vh auto;padding:0 16px;color:#1d1d1f}}
code{{background:#f2f2f2;padding:2px 6px;border-radius:6px}}</style></head>
<body><img src="/icon.svg" width="56" height="56" alt="">
<h1>Woodchunk</h1>
<p>This is Woodchunk's server for AI assistants. Add <code>{s.mcp_url}</code> as a custom connector in Claude,
ChatGPT or Cursor, then sign in with your Woodchunk account.</p>
<p><a href="{web}">Open Woodchunk</a></p></body></html>"""
