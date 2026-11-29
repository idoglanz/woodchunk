"""Changing a project from an MCP tool: load, apply one change, save through the API's own save
(access check, version check, frame derivation), and retry on a concurrent edit.

Unlike AI proposals (services/proposals.py), which quietly drop what doesn't fit, a tool call that
names a missing assembly, part or material fails with a message saying what exists instead.
"""

from __future__ import annotations

import re
from collections.abc import Callable

from fastapi import HTTPException, status
from fastmcp.exceptions import ToolError

from app.models.catalog import CatalogItem, ItemKind
from app.models.project import Assembly, HardwareLine, Part, Project, ProjectContent, ProjectUpdate
from app.models.user import User
from app.routers import projects
from app.routers.deps import load_items, load_project

RETRIES = 3
CONFLICT = "Someone else changed this project"


def content_of(p: Project) -> ProjectContent:
    return ProjectContent.model_validate(p.model_dump(include=set(ProjectContent.model_fields)))


async def edit[R](project_id: str, user: User, change: Callable[[ProjectContent], R]) -> tuple[Project, R]:
    """Apply `change` (which edits the content in place and may raise ToolError) and save. A change
    is semantic ("add a part to B"), so when someone saves in between it is simply applied again to
    the fresh project."""
    for attempt in range(RETRIES):
        p = await load_project(project_id, user, "edit")
        content = content_of(p)
        result = change(content)
        body = ProjectUpdate.model_validate({**content.model_dump(), "version": p.version})
        try:
            return await projects.save_project(p.id, body, user), result
        except HTTPException as e:
            if e.status_code == status.HTTP_409_CONFLICT and CONFLICT in str(e.detail) and attempt < RETRIES - 1:
                continue
            raise
    raise AssertionError("unreachable")


def find_assembly(c: ProjectContent, ref: str) -> Assembly:
    k = (ref or "").strip()
    a = next((a for a in c.assemblies if a.letter.upper() == k.upper() or a.id == k), None)
    if a is None:
        have = ", ".join(f"{a.letter} ({a.name or 'unnamed'})" for a in c.assemblies) or "none yet"
        raise ToolError(f"No assembly {ref!r} in this project. Assemblies: {have}.")
    return a


LABEL = re.compile(r"^([A-Za-z]+)(\d+)$")


def find_part(c: ProjectContent, ref: str) -> tuple[Assembly, Part]:
    """A part by its label ("B2": assembly B, second part) or its id."""
    k = (ref or "").strip()
    m = LABEL.match(k)
    if m:
        a = next((a for a in c.assemblies if a.letter.upper() == m.group(1).upper()), None)
        i = int(m.group(2)) - 1
        if a is not None and 0 <= i < len(a.parts):
            return a, a.parts[i]
    for a in c.assemblies:
        for p in a.parts:
            if p.id == k:
                return a, p
    raise ToolError(f"No part {ref!r}. Parts are labelled by assembly letter and position, like A1 or B3: "
                    "get_project lists them.")


def find_hardware(c: ProjectContent, assembly: str | None, ref: str) -> tuple[list[HardwareLine], HardwareLine]:
    lines = find_assembly(c, assembly).hardware if assembly else c.extras
    k = (ref or "").strip()
    line = next((h for h in lines if h.id == k), None) or next((h for h in lines if h.name.lower() == k.lower()), None)
    if line is None:
        where = f"assembly {assembly}" if assembly else "the project's extras"
        have = ", ".join(f"{h.name or h.item_id} (id {h.id})" for h in lines) or "none"
        raise ToolError(f"No hardware {ref!r} in {where}. There: {have}.")
    return lines, line


def not_drawn(a: Assembly) -> None:
    if a.frame is not None:
        raise ToolError(f"Assembly {a.letter} is drawn as a 3D frame: its parts are worked out from the frame. "
                        "Change the frame with set_frame, or clear_frame to type parts by hand.")


async def materials(ids: set[str]) -> dict[str, CatalogItem]:
    return await load_items({i for i in ids if i})


def check_material(items: dict[str, CatalogItem], item_id: str, kinds: set[ItemKind]) -> CatalogItem:
    item = items.get(item_id)
    if item is None or item.status == "retired":
        raise ToolError(f"No catalog item {item_id!r}. Find materials with search_catalog and use their id.")
    if item.kind not in kinds:
        want = " or ".join(sorted(k.value for k in kinds))
        raise ToolError(f"{item.display_name('en')} is {item.kind.value}; this needs {want}.")
    return item


CUTTABLE = {ItemKind.lumber, ItemKind.sheet}


def shape_part(part: Part, item: CatalogItem | None) -> None:
    """Sheet parts have a width; lumber parts don't (and can't be grain-locked)."""
    if item is not None and item.kind == ItemKind.sheet:
        if not part.width_mm:
            raise ToolError(f"{item.display_name('en')} is a sheet: give the part a width_mm too.")
    else:
        if part.width_mm:
            raise ToolError("Only sheet parts have a width; a board part is just its length.")
        part.width_mm, part.grain_locked = None, False
