"""The Woodchunk MCP tools. Each one calls the API's router functions (or edits.edit, which saves
through them), so it follows exactly the web app's rules for access, versions and frames."""

from typing import Annotated, Any, Literal

from fastmcp.exceptions import ToolError
from fastmcp.server.auth import require_scopes
from mcp.types import ToolAnnotations
from pydantic import BaseModel, Field

from app.config import get_settings
from app.mcp import views
from app.mcp.auth import READ, WRITE, caller
from app.mcp.edits import (
    CUTTABLE,
    check_material,
    edit,
    find_assembly,
    find_hardware,
    find_part,
    materials,
    not_drawn,
    shape_part,
)
from app.mcp.server import api_errors, mcp
from app.models.catalog import ItemKind
from app.models.frame import Frame
from app.models.inventory import InventoryIn, StockKind, StockStatus
from app.models.project import (
    Assembly,
    CuttingSettings,
    HardwareLine,
    Part,
    Project,
    ProjectContent,
    ProjectCreate,
    ProjectStatus,
    ProjectUpdate,
)
from app.routers import catalog, inventory, projects
from app.routers.deps import load_project, plan_for, project_item_ids

Lang = Literal["en", "he"]
ProjectId = Annotated[str, Field(description="The project's id (from list_projects or create_project).")]
AssemblyRef = Annotated[str, Field(description='Assembly letter ("A") or id.')]
PartRef = Annotated[str, Field(description='Part label ("B2": assembly B, second part) or id.')]

READ_ONLY = ToolAnnotations(readOnlyHint=True, openWorldHint=False)
CHANGE = ToolAnnotations(readOnlyHint=False, destructiveHint=False, openWorldHint=False)
REMOVE = ToolAnnotations(readOnlyHint=False, destructiveHint=True, openWorldHint=False)


def reads(**kw):
    register = mcp.tool(auth=require_scopes(READ), annotations=READ_ONLY, **kw)
    return lambda fn: register(api_errors(fn))


def changes(destructive: bool = False, **kw):
    register = mcp.tool(auth=require_scopes(WRITE), annotations=REMOVE if destructive else CHANGE, **kw)
    return lambda fn: register(api_errors(fn))


def app_url(path: str) -> str:
    base = next((u.strip().rstrip("/") for u in get_settings().frontend_url.split(",") if u.strip()), "")
    return f"{base}{path}"


async def project_out(p: Project, raw: bool = False) -> dict[str, Any]:
    items = await materials(project_item_ids(p))
    return {**views.project_view(p, items, raw), "url": app_url(f"/projects/{p.id}")}


# ------------------------------------------------------------------ who and what


@reads()
async def whoami() -> dict[str, Any]:
    """The signed-in Woodchunk user and their default cutting settings (saw widths, trims)."""
    user = await caller()
    return {"id": user.id, "name": user.name, "email": user.email, "cutting_defaults": user.prefs.cutting.model_dump()}


@reads()
async def list_projects(archived: bool = False) -> list[dict[str, Any]]:
    """The user's projects (owned or shared with them), most recently changed first. Set archived=true
    for archived ones."""
    user = await caller()
    return [views.summary_view(s) for s in await projects.list_projects(archived=archived, user=user)]


@reads()
async def get_project(project_id: ProjectId, include_raw: Annotated[bool, Field(
        description="Also return the full stored content (frames, sketches) as JSON.")] = False) -> dict[str, Any]:
    """Everything about a project: status, version, cutting settings, assemblies with their parts
    (labels, materials, sizes, angled ends), hardware, extras, sketches and members."""
    user = await caller()
    return await project_out(await load_project(project_id, user, "view"), include_raw)


@reads()
async def search_catalog(
    query: Annotated[str, Field(description='Words to match, e.g. "pine 45x95", "plywood 18", "hinge".')] = "",
    kind: Annotated[ItemKind | None, Field(description="lumber, sheet or hardware.")] = None,
    limit: Annotated[int, Field(ge=1, le=100)] = 25,
) -> list[dict[str, Any]]:
    """Find catalog materials: boards (lumber, sizes thickness × width), sheets (thickness) and
    hardware, with stock lengths, sheet sizes and prices. Use the returned `id` as item_id."""
    user = await caller()
    found = await catalog.list_catalog(q=query, kind=kind, status_=None, supplier_id=None, ids="", user=user)
    return [views.item_view(it) for it in found[:limit]]


@reads()
async def get_catalog_item(item_id: str) -> dict[str, Any]:
    """One catalog item in full: stock lengths and prices, sheet sizes, supplier, grain."""
    user = await caller()
    return views.item_view(await catalog.get_item(item_id, user=user), full=True)


@reads()
async def list_templates() -> list[dict[str, Any]]:
    """Ready-made projects to start from (pass the id to create_project as template_id)."""
    user = await caller()
    return [t.model_dump() for t in await projects.list_templates(user=user)]


# ------------------------------------------------------------------ plan, shopping, cut list


@reads()
async def get_plan(project_id: ProjectId, lang: Lang = "en") -> dict[str, Any]:
    """The cutting plan: what to buy, how each board is cut (part labels and lengths), sheet layouts,
    total cost, waste, and parts that don't fit any stock (with the reason)."""
    user = await caller()
    return views.plan_view(await projects.get_plan(project_id, lang=lang, user=user))


@reads()
async def get_shopping_list(project_id: ProjectId, lang: Lang = "en") -> dict[str, Any]:
    """The shopping list, grouped by supplier, with quantities, prices and what's ticked off."""
    user = await caller()
    return (await projects.get_shopping(project_id, lang=lang, user=user)).model_dump(mode="json")


@reads()
async def get_cut_list(project_id: ProjectId) -> list[dict[str, Any]]:
    """The shop sheet: every part with its total quantity, sizes, saw angles and which board or
    sheet it's cut from."""
    user = await caller()
    p = await load_project(project_id, user, "view")
    plan, items, _, _ = await plan_for(p)
    where: dict[str, set[str]] = {}
    for lp in plan.lumber:
        for i, pat in enumerate(lp.patterns, start=1):
            for s in pat.segments:
                if s.kind == "part":
                    where.setdefault(s.part_id, set()).add(f"{lp.name}: {pat.stock_length / 1000:.1f} m board #{i}")
    for sp in plan.sheets:
        for i, lay in enumerate(sp.layouts, start=1):
            for pt in lay.parts:
                where.setdefault(pt.part_id, set()).add(f"{sp.name}: sheet #{i}")
    rows = []
    for a in p.assemblies:
        for i, pt in enumerate(a.parts):
            row = views.part_view(f"{a.letter}{i + 1}", pt, items)
            row.update(assembly=f"{a.letter} {a.name} ×{a.qty}", total_qty=pt.qty * a.qty,
                       cut_from=sorted(where.get(pt.id, [])) or None)
            rows.append({k: v for k, v in row.items() if v is not None})
    return rows


# ------------------------------------------------------------------ projects


@changes()
async def create_project(name: str, description: str = "", template_id: Annotated[str | None, Field(
        description="Start from a template (list_templates).")] = None) -> dict[str, Any]:
    """Create a project, empty or from a template. Cutting settings start from the user's defaults."""
    user = await caller()
    p = await projects.create_project(ProjectCreate(name=name, description=description, template_id=template_id), user=user)
    return await project_out(p)


class SettingsChange(BaseModel):
    """Only the fields given change."""
    kerf_sheet_mm: float | None = Field(default=None, description="Saw cut width for sheets.")
    kerf_lumber_mm: float | None = Field(default=None, description="Saw cut width for boards.")
    end_trim_mm: float | None = Field(default=None, description="Squared off the factory end of each board.")
    edge_trim_mm: float | None = Field(default=None, description="Trimmed off every sheet edge.")
    allow_rotation: bool | None = Field(default=None, description="Rotate sheet parts that aren't grain-locked.")
    min_offcut_mm: float | None = Field(default=None, description="Shortest board leftover worth keeping.")
    min_offcut_sheet_mm: float | None = Field(default=None, description="Narrowest sheet leftover worth keeping.")
    max_stock_length_mm: float | None = Field(default=None, description="Longest board the user can carry (0 clears it).")
    use_inventory: bool | None = Field(default=None, description="Plan with the user's workshop stock first.")
    max_miter_deg: float | None = None
    max_bevel_deg: float | None = None


@changes()
async def update_project(project_id: ProjectId, name: str | None = None, description: str | None = None,
                         settings: SettingsChange | None = None) -> dict[str, Any]:
    """Rename a project, change its description or its cutting settings."""
    user = await caller()

    def change(c: ProjectContent) -> None:
        if name is not None:
            c.name = name
        if description is not None:
            c.description = description
        if settings is not None:
            merged = {**c.settings.model_dump(), **settings.model_dump(exclude_none=True)}
            if merged.get("max_stock_length_mm") == 0:
                merged["max_stock_length_mm"] = None
            c.settings = CuttingSettings.model_validate(merged)

    p, _ = await edit(project_id, user, change)
    return await project_out(p)


@changes()
async def duplicate_project(project_id: ProjectId) -> dict[str, Any]:
    """Copy a project (the user owns the copy)."""
    user = await caller()
    return await project_out(await projects.duplicate_project(project_id, user=user))


@changes()
async def archive_project(project_id: ProjectId, archived: bool = True) -> dict[str, Any]:
    """Archive a project (or bring it back with archived=false). Owner only."""
    user = await caller()
    return await project_out(await projects.archive_project(project_id, projects.ArchiveIn(archived=archived), user=user))


@changes(destructive=True)
async def delete_project(project_id: ProjectId) -> str:
    """Delete an archived project for good. Owner only; archive it first. Confirm with the user."""
    user = await caller()
    await projects.delete_project(project_id, user=user)
    return "Deleted."


@changes(destructive=True)
async def set_project_status(project_id: ProjectId, status: Annotated[ProjectStatus, Field(
        description="planning → bought (records the purchase) → cut (uses up workshop stock, keeps offcuts) → done.")],
) -> dict[str, Any]:
    """Move a project along: bought, cut, done (or back). Cutting changes the workshop inventory, and
    a done project can't be edited until it's moved back to cut. Confirm with the user."""
    user = await caller()
    return await project_out(await projects.set_status(project_id, projects.StatusIn(status=status), user=user))


@changes()
async def create_invite(project_id: ProjectId, role: Literal["editor", "viewer"] = "editor") -> dict[str, Any]:
    """A link that lets someone join the project (valid 14 days). Owner only."""
    user = await caller()
    inv = await projects.create_invite(project_id, projects.InviteIn(role=role), user=user)
    return {"link": app_url(f"/join/{inv.token}"), "role": inv.role, "expires_at": inv.expires_at.isoformat()}


# ------------------------------------------------------------------ assemblies


@changes()
async def add_assembly(project_id: ProjectId, name: str, qty: Annotated[int, Field(ge=1, le=10000, description=(
        "How many times it's built."))] = 1, notes: str = "") -> dict[str, Any]:
    """Add an assembly (a group of parts built qty times, like "Side frame ×2"). Returns its letter."""
    user = await caller()

    def change(c: ProjectContent) -> str:
        a = Assembly(name=name, qty=qty, notes=notes)
        c.assemblies.append(a)
        return a.id

    p, aid = await edit(project_id, user, change)
    a = next(a for a in p.assemblies if a.id == aid)
    return {"letter": a.letter, "id": a.id, "name": a.name, "qty": a.qty, "project_version": p.version}


@changes()
async def update_assembly(project_id: ProjectId, assembly: AssemblyRef, name: str | None = None,
                          qty: Annotated[int | None, Field(ge=1, le=10000)] = None, notes: str | None = None) -> dict[str, Any]:
    """Rename an assembly, change how many are built, or its notes."""
    user = await caller()

    def change(c: ProjectContent) -> str:
        a = find_assembly(c, assembly)
        if name is not None:
            a.name = name
        if qty is not None:
            a.qty = qty
        if notes is not None:
            a.notes = notes
        return a.id

    p, aid = await edit(project_id, user, change)
    items = await materials(project_item_ids(p))
    return views.assembly_view(next(a for a in p.assemblies if a.id == aid), items)


@changes(destructive=True)
async def remove_assembly(project_id: ProjectId, assembly: AssemblyRef) -> str:
    """Remove an assembly with all its parts and hardware. Later assemblies keep their letters."""
    user = await caller()

    def change(c: ProjectContent) -> str:
        a = find_assembly(c, assembly)
        c.assemblies = [x for x in c.assemblies if x.id != a.id]
        for sk in c.sketches:  # its sketches stay, no longer tied to it
            if sk.assembly_id == a.id:
                sk.assembly_id = None
        return f"Removed {a.letter} {a.name}."

    _, msg = await edit(project_id, user, change)
    return msg


# ------------------------------------------------------------------ parts


class PartIn(BaseModel):
    name: str = Field(default="", max_length=120)
    item_id: str = Field(description="Catalog material id (lumber or sheet) from search_catalog.")
    qty: int = Field(default=1, ge=1, le=10000, description="Per assembly.")
    length_mm: float = Field(gt=0, le=100_000, description="Along the grain for sheet parts.")
    width_mm: float | None = Field(default=None, gt=0, le=100_000, description="Sheet parts only.")
    grain_locked: bool = Field(default=False, description="Sheet parts: the grain must run along the length.")
    notes: str = ""


@changes()
async def add_parts(project_id: ProjectId, assembly: AssemblyRef,
                    parts: Annotated[list[PartIn], Field(min_length=1, max_length=200)]) -> dict[str, Any]:
    """Add parts to an assembly (several at once). Returns their labels."""
    user = await caller()
    items = await materials({pt.item_id for pt in parts})

    def change(c: ProjectContent) -> list[str]:
        a = find_assembly(c, assembly)
        not_drawn(a)
        new = []
        for pin in parts:
            item = check_material(items, pin.item_id, CUTTABLE)
            pt = Part(**pin.model_dump())
            shape_part(pt, item)
            new.append(pt)
        a.parts.extend(new)
        return [pt.id for pt in new]

    p, ids = await edit(project_id, user, change)
    labels = p.part_labels()
    all_items = await materials(project_item_ids(p))
    added = [views.part_view(labels[pt.id], pt, all_items) for a in p.assemblies for pt in a.parts if pt.id in ids]
    return {"added": added, "project_version": p.version}


@changes()
async def update_part(project_id: ProjectId, part: PartRef, name: str | None = None,
                      item_id: str | None = None, qty: Annotated[int | None, Field(ge=1, le=10000)] = None,
                      length_mm: Annotated[float | None, Field(gt=0, le=100_000)] = None,
                      width_mm: Annotated[float | None, Field(gt=0, le=100_000)] = None,
                      grain_locked: bool | None = None, notes: str | None = None) -> dict[str, Any]:
    """Change a part. Setting its length by hand stops it following a sketch line."""
    user = await caller()
    p0 = await load_project(project_id, user, "view")
    items = await materials(project_item_ids(p0) | ({item_id} if item_id else set()))

    def change(c: ProjectContent) -> str:
        a, pt = find_part(c, part)
        not_drawn(a)
        if item_id is not None:
            check_material(items, item_id, CUTTABLE)
            pt.item_id = item_id
        for field, value in (("name", name), ("qty", qty), ("width_mm", width_mm), ("grain_locked", grain_locked),
                             ("notes", notes)):
            if value is not None:
                setattr(pt, field, value)
        if length_mm is not None:
            pt.length_mm = length_mm
            pt.sketch = None
        item = items.get(pt.item_id or "")
        if item is not None and item.kind == ItemKind.sheet:
            shape_part(pt, item)
        elif item is not None and item.kind == ItemKind.lumber:
            if width_mm is not None:
                raise ToolError("Only sheet parts have a width; a board part is just its length.")
            pt.width_mm, pt.grain_locked = None, False  # moved from a sheet to a board
        # A material we didn't load (changed by someone meanwhile): leave its sizes as they are.
        return pt.id

    p, pid = await edit(project_id, user, change)
    pt = next(x for a in p.assemblies for x in a.parts if x.id == pid)
    return {**views.part_view(p.part_labels()[pid], pt, items), "project_version": p.version}


@changes(destructive=True)
async def remove_parts(project_id: ProjectId, parts: Annotated[list[PartRef], Field(min_length=1, max_length=500)]) -> str:
    """Remove parts. Labels after them in the same assembly move up (B3 becomes B2)."""
    user = await caller()

    def change(c: ProjectContent) -> list[str]:
        found = [find_part(c, ref) for ref in parts]
        for a, _ in found:
            not_drawn(a)
        gone = {pt.id for _, pt in found}
        labels = [f"{a.letter}{a.parts.index(pt) + 1} {pt.name}".strip() for a, pt in found]
        for a in c.assemblies:
            a.parts = [pt for pt in a.parts if pt.id not in gone]
        return list(dict.fromkeys(labels))

    _, removed = await edit(project_id, user, change)
    return f"Removed {', '.join(removed)}."


# ------------------------------------------------------------------ hardware


@changes()
async def add_hardware(project_id: ProjectId, qty: Annotated[float, Field(gt=0, le=1e6)],
                       item_id: Annotated[str | None, Field(description="Catalog hardware id; or give a name.")] = None,
                       name: str = "", unit_price: Annotated[float | None, Field(ge=0, description=(
                           "For hardware not in the catalog."))] = None,
                       assembly: Annotated[str | None, Field(description=(
                           "Assembly letter (counted per assembly built); omit for the project's extras."))] = None,
                       ) -> dict[str, Any]:
    """Add hardware (screws, hinges, glue…) to an assembly or the project's extras."""
    user = await caller()
    if not item_id and not name.strip():
        raise ToolError("Give an item_id from search_catalog (kind hardware) or a name.")
    items = await materials({item_id} if item_id else set())

    def change(c: ProjectContent) -> str:
        lines = find_assembly(c, assembly).hardware if assembly else c.extras
        item = check_material(items, item_id, {ItemKind.hardware}) if item_id else None
        h = HardwareLine(item_id=item_id, name=name.strip() or (item.name.en if item else ""), qty=qty,
                         unit_price=None if item_id else unit_price)
        lines.append(h)
        return h.id

    p, hid = await edit(project_id, user, change)
    line = next(h for h in [*p.extras, *(h for a in p.assemblies for h in a.hardware)] if h.id == hid)
    return {**views.hardware_view(line, items), "project_version": p.version}


@changes()
async def update_hardware(project_id: ProjectId, hardware: Annotated[str, Field(description="Hardware id or name.")],
                          assembly: str | None = None, qty: Annotated[float | None, Field(gt=0, le=1e6)] = None,
                          name: str | None = None, unit_price: Annotated[float | None, Field(ge=0)] = None) -> str:
    """Change a hardware line's quantity, name or price (assembly letter, or omit for extras)."""
    user = await caller()

    def change(c: ProjectContent) -> str:
        _, h = find_hardware(c, assembly, hardware)
        if qty is not None:
            h.qty = qty
        if name is not None:
            h.name = name
        if unit_price is not None:
            h.unit_price = unit_price
        return f"{h.name or h.item_id} ×{h.qty:g}"

    _, text = await edit(project_id, user, change)
    return f"Updated {text}."


@changes(destructive=True)
async def remove_hardware(project_id: ProjectId, hardware: Annotated[str, Field(description="Hardware id or name.")],
                          assembly: str | None = None) -> str:
    """Remove a hardware line (assembly letter, or omit for extras)."""
    user = await caller()

    def change(c: ProjectContent) -> str:
        lines, h = find_hardware(c, assembly, hardware)
        lines.remove(h)
        return h.name or h.item_id or h.id

    _, text = await edit(project_id, user, change)
    return f"Removed {text}."


# ------------------------------------------------------------------ 3D frames


@changes()
async def set_frame(project_id: ProjectId, assembly: AssemblyRef, frame: Annotated[Frame, Field(description=(
        "A 3D frame (weldment). Axes: X width, Y depth, Z up, mm. params: named sizes (W, D, H) that node "
        "coordinates may use as expressions (\"W\", \"H - 40\", \"D/2\"). nodes: points. members: bars between two "
        "nodes, each with a lumber/steel item_id (search_catalog); anchor says which point of the profile sits on "
        "the line (auto follows defaults.lines: outside dimensions keep the bars inside the lines); roll_deg turns "
        "the bar about its axis. joints: per-node overrides (miter, or butt with the member that runs through); "
        "defaults.corner is the rest."))]) -> dict[str, Any]:
    """Draw an assembly as a 3D frame. Its parts (lengths, miter and bevel angles) are worked out
    from the frame and replace any typed parts. Returns the parts and any frame warnings."""
    user = await caller()
    ids = {m.item_id for m in frame.members if m.item_id}
    items = await materials(ids)
    for i in ids:
        check_material(items, i, {ItemKind.lumber})

    def change(c: ProjectContent) -> str:
        a = find_assembly(c, assembly)
        a.frame = frame
        a.parts = []
        return a.id

    p, aid = await edit(project_id, user, change)
    a = next(a for a in p.assemblies if a.id == aid)
    return {**views.assembly_view(a, items), "project_version": p.version}


@changes(destructive=True)
async def clear_frame(project_id: ProjectId, assembly: AssemblyRef) -> dict[str, Any]:
    """Stop drawing an assembly in 3D: its current parts stay as typed parts (without angles)."""
    user = await caller()

    def change(c: ProjectContent) -> str:
        a = find_assembly(c, assembly)
        if a.frame is None:
            raise ToolError(f"Assembly {a.letter} isn't drawn in 3D.")
        a.frame = None
        return a.id

    p, aid = await edit(project_id, user, change)
    items = await materials(project_item_ids(p))
    return views.assembly_view(next(a for a in p.assemblies if a.id == aid), items)


@changes(destructive=True)
async def replace_project_content(project_id: ProjectId, version: Annotated[int, Field(description=(
        "The project's current version (get_project): the save fails if someone changed it since."))],
        content: ProjectContent) -> dict[str, Any]:
    """Replace a project's whole content (name, settings, assemblies, extras, sketches) in one go:
    for changes no other tool covers. Start from get_project(include_raw=true) and change only what's
    needed. Lengths of parts cut to sketch beams refresh only when the sketch is edited in the web app."""
    user = await caller()
    p = await projects.save_project(project_id, ProjectUpdate.model_validate({**content.model_dump(), "version": version}),
                                    user=user)
    return await project_out(p)


# ------------------------------------------------------------------ workshop inventory


@reads()
async def list_inventory(include_used: bool = False) -> list[dict[str, Any]]:
    """The user's workshop stock: whole boards and sheets and offcuts, which plans use first."""
    user = await caller()
    return [views.inventory_view(e) for e in await inventory.list_inventory(include_used=include_used, user=user)]


@changes()
async def add_inventory(item_id: str, length_mm: Annotated[float, Field(gt=0)], qty: Annotated[int, Field(ge=1)] = 1,
                        width_mm: Annotated[float | None, Field(gt=0, description="Sheets only.")] = None,
                        kind: StockKind = StockKind.offcut, note: str = "") -> dict[str, Any]:
    """Add stock to the workshop (a lumber or sheet material from search_catalog)."""
    user = await caller()
    e = await inventory.add_inventory(InventoryIn(item_id=item_id, length_mm=length_mm, qty=qty, width_mm=width_mm,
                                                  kind=kind, note=note), user=user)
    return views.inventory_view(e)


@changes()
async def update_inventory(entry_id: str, qty: Annotated[int | None, Field(ge=1)] = None,
                           length_mm: Annotated[float | None, Field(gt=0)] = None,
                           width_mm: Annotated[float | None, Field(gt=0)] = None, note: str | None = None,
                           status: StockStatus | None = None) -> dict[str, Any]:
    """Change a workshop stock entry, or mark it used."""
    user = await caller()
    patch = inventory.InventoryPatch(qty=qty, length_mm=length_mm, width_mm=width_mm, note=note, status=status)
    return views.inventory_view(await inventory.patch_inventory(entry_id, patch, user=user))


@changes(destructive=True)
async def remove_inventory(entry_id: str) -> str:
    """Remove a workshop stock entry."""
    user = await caller()
    await inventory.delete_inventory(entry_id, user=user)
    return "Removed."

