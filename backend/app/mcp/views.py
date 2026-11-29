"""What MCP tools return: compact, labelled JSON an assistant can read and refer back to. Sizes in
mm; parts by their label (A1, B2…), materials by name with their catalog id."""

from __future__ import annotations

from typing import Any

from app.models.catalog import CatalogItem, CatalogItemOut
from app.models.inventory import InventoryOut
from app.models.plan import PlanOut
from app.models.project import Assembly, HardwareLine, Part, Project, ProjectSummary
from app.routers.projects import ends_text


def _n(v: float | None) -> float | None:
    return None if v is None else round(v, 1)


def _drop_empty(d: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in d.items() if v not in (None, "", [], {})}


def material_name(items: dict[str, CatalogItem], item_id: str | None) -> str:
    item = items.get(item_id or "")
    return item.display_name("en") if item else ("unknown material" if item_id else "no material")


def part_view(label: str, pt: Part, items: dict[str, CatalogItem]) -> dict[str, Any]:
    return _drop_empty({
        "label": label, "id": pt.id, "name": pt.name, "item_id": pt.item_id,
        "material": material_name(items, pt.item_id), "qty": pt.qty, "length_mm": _n(pt.length_mm),
        "width_mm": _n(pt.width_mm), "grain_locked": pt.grain_locked or None, "notes": pt.notes,
        "short_point_mm": _n(pt.short_mm) if pt.short_mm is not None and abs(pt.short_mm - pt.length_mm) > 0.05 else None,
        "ends": ends_text(pt, "en"),
        "from_sketch": f"{pt.sketch.sketch_id}/{pt.sketch.shape_id}" if pt.sketch else None,
        "from_frame": bool(pt.members) or None,
    })


def hardware_view(h: HardwareLine, items: dict[str, CatalogItem]) -> dict[str, Any]:
    return _drop_empty({"id": h.id, "name": h.name or material_name(items, h.item_id), "item_id": h.item_id,
                        "qty": h.qty, "unit_price": h.unit_price})


def frame_view(a: Assembly) -> dict[str, Any] | None:
    f = a.frame
    if f is None:
        return None
    return _drop_empty({
        "params": {p.name: p.mm for p in f.params}, "nodes": len(f.nodes), "members": len(f.members),
        "corner": f.defaults.corner, "lines": f.defaults.lines, "warnings": a.frame_warnings,
    })


def assembly_view(a: Assembly, items: dict[str, CatalogItem]) -> dict[str, Any]:
    return _drop_empty({
        "letter": a.letter, "id": a.id, "name": a.name, "qty": a.qty, "notes": a.notes,
        "drawn_3d": frame_view(a),
        "parts": [part_view(f"{a.letter}{i + 1}", pt, items) for i, pt in enumerate(a.parts)],
        "hardware": [hardware_view(h, items) for h in a.hardware],
    })


def project_view(p: Project, items: dict[str, CatalogItem], raw: bool = False) -> dict[str, Any]:
    out = _drop_empty({
        "id": p.id, "name": p.name, "description": p.description, "status": p.status.value, "archived": p.archived,
        "version": p.version, "updated_at": p.updated_at.isoformat(), "last_total_cost": p.last_total,
        "settings": p.settings.model_dump(),
        "assemblies": [assembly_view(a, items) for a in p.assemblies],
        "extras": [hardware_view(h, items) for h in p.extras],
        "sketches": [_drop_empty({"id": s.id, "name": s.name, "assembly_id": s.assembly_id, "points": len(s.points),
                                  "shapes": len(s.shapes), "beams": sum(1 for x in s.shapes if x.kind == "line" and x.beam)})
                     for s in p.sketches],
        "members": [_drop_empty({"name": m.name or m.email, "role": m.role.value}) for m in p.members],
    })
    if raw:
        out["content"] = p.model_dump(mode="json", include={"name", "description", "settings", "assemblies", "extras",
                                                           "sketches"})
    return out


def summary_view(s: ProjectSummary) -> dict[str, Any]:
    return _drop_empty({"id": s.id, "name": s.name, "description": s.description, "status": s.status.value,
                        "role": s.role.value, "updated_at": s.updated_at.isoformat(), "assemblies": s.assemblies,
                        "parts": s.parts, "total_cost": s.total_cost, "owner": s.owner_name,
                        "archived": s.archived or None})


def item_view(it: CatalogItemOut | CatalogItem, full: bool = False) -> dict[str, Any]:
    out = _drop_empty({
        "id": it.id, "kind": it.kind.value, "name": it.name.en, "name_he": it.name.he, "material": it.material,
        "treatment": it.treatment, "thickness_mm": it.thickness_mm, "width_mm": it.width_mm,
        "profile": it.profile.model_dump() if it.profile else None,
        "price_per_m": it.price_per_m, "price": it.price, "unit": it.unit if it.kind == "hardware" else None,
        "pack_size": it.pack_size if it.pack_size > 1 else None,
        "stock_lengths_mm": [s.length_mm for s in it.lumber_stock],
        "sheet_sizes_mm": [f"{s.length_mm:g} x {s.width_mm:g}" for s in it.sheet_stock],
        "supplier": getattr(it, "supplier_name", "") or None, "status": it.status.value if it.status != "active" else None,
    })
    if full:
        out.update(_drop_empty({
            "lumber_stock": [s.model_dump() for s in it.lumber_stock], "sheet_stock": [s.model_dump() for s in it.sheet_stock],
            "has_grain": it.has_grain if it.kind == "sheet" else None, "kg_per_m": it.kg_per_m, "url": it.url,
            "sku": it.sku, "category": it.category, "tags": it.tags,
        }))
    return out


def plan_view(plan: PlanOut) -> dict[str, Any]:
    t = plan.totals
    return _drop_empty({
        "currency": plan.currency,
        "totals": {"cost": t.cost, "lumber": t.lumber_cost, "sheets": t.sheet_cost, "hardware": t.hardware_cost,
                   "boards": t.boards, "sheets_count": t.sheets, "from_inventory": t.from_inventory,
                   "parts": t.parts, "used_pct": t.used_pct, "offcut_pct": t.offcut_pct, "waste_pct": t.waste_pct,
                   "unpriced_lines": t.unpriced_lines or None},
        "lumber": [_drop_empty({
            "item_id": lp.item_id, "material": lp.name, "cost": lp.cost, "waste_pct": lp.waste_pct,
            "buy": [_drop_empty({"length_mm": b.length_mm, "qty": b.qty, "unit_price": b.unit_price,
                                 "source": b.source if b.source != "buy" else None}) for b in lp.buy],
            "patterns": [_drop_empty({
                "board_mm": pat.stock_length, "count": pat.count, "source": pat.source if pat.source != "buy" else None,
                "cuts": [f"{s.label} {s.length:g}" for s in pat.segments if s.kind == "part"],
                "leftover_mm": round(pat.leftover), "leftover_kept": pat.leftover_kept or None,
            }) for pat in lp.patterns],
        }) for lp in plan.lumber],
        "sheets": [_drop_empty({
            "item_id": sp.item_id, "material": sp.name, "cost": sp.cost, "waste_pct": sp.waste_pct,
            "buy": [_drop_empty({"length_mm": b.length_mm, "width_mm": b.width_mm, "qty": b.qty,
                                 "unit_price": b.unit_price, "source": b.source if b.source != "buy" else None})
                    for b in sp.buy],
            "layouts": [{"sheet_mm": f"{lay.length:g} x {lay.width:g}", "used_pct": lay.used_pct,
                         "parts": [f"{pt.label} {pt.w:g}x{pt.h:g}{' (rotated)' if pt.rotated else ''}" for pt in lay.parts],
                         "cuts": len(lay.cuts)} for lay in sp.layouts],
        }) for sp in plan.sheets],
        "hardware": [_drop_empty({"name": h.name, "item_id": h.item_id, "qty": h.qty, "packs": h.packs,
                                  "unit_price": h.unit_price, "total": h.total}) for h in plan.hardware],
        "unplaced": [{"label": u.label, "name": u.name, "reason": u.reason} for u in plan.unplaced],
        "warnings": plan.warnings,
    })


def inventory_view(e: InventoryOut) -> dict[str, Any]:
    return _drop_empty({"id": e.id, "item_id": e.item_id, "material": e.item_name, "kind": e.kind.value,
                        "length_mm": e.length_mm, "width_mm": e.width_mm, "qty": e.qty, "note": e.note,
                        "status": e.status.value if e.status != "available" else None,
                        "from_project": e.source_project_name})
