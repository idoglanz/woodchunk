# Sketch pad: plan

A 2D scratch pad per project (several per project): draw roughly, pin the dimensions and angles you
know, and the rest is worked out. Decisions (2026-10-28): lines, circles and arcs; a Sketches section in
Build, each sketch opening full-screen; phones view and change numbers (drawing on bigger screens); no
link to parts yet.

## How it behaves

1. **Draw roughly.** Line (chains), rectangle, circle, arc. Lines within a few degrees of level or
   upright snap to it (and get that constraint); ends snap to existing points (they share the point).
2. **Pin what you know.** Dimensions (length, distance, angle, radius/diameter) and relations
   (horizontal, vertical, parallel, perpendicular, equal, tangent, point on line/circle, midpoint,
   fixed). The drawing moves to satisfy them, staying as close as it can to what you drew.
3. **Everything else is measured.** Select anything to see its length / angle / radius as a grey,
   calculated dimension; "show all measurements" labels every line.
4. **Status.** Blue = can still move, black = fully determined, red = conflicting (with which
   constraints). A footer says "Fully defined", "3 more dimensions to fix it" or what conflicts.

## Data (saved in the project)

`ProjectContent.sketches: Sketch[]` — saved, merged, synced and shared like the rest of the project
(lists are keyed by id, so two people editing different sketches, or different parts of one, merge).

```
Sketch     { id, name, points: Point[], shapes: Shape[], constraints: Constraint[] }
Point      { id, x, y }                                   // mm, y up
Shape      line { id, a, b } | circle { id, c, r } | arc { id, c, a, b }   // arc: centre, start, end (counter-clockwise)
           + construction: bool                          // a helper: positions the rest, not a part
Constraint { id, kind, refs: string[], value?, driving: bool, side? }   // side: which way round a tangent is
```

Kinds: `coincident`, `horizontal`, `vertical`, `parallel`, `perpendicular`, `equal`, `tangent`,
`on_line`, `on_circle`, `midpoint`, `fix`, `collinear`, `symmetric` (two points and a mirror line),
and dimensions `distance` (point–point or a line's length),
`point_line_distance`, `angle` (signed, from line 1 to line 2), `radius`, `diameter`. A dimension with
`driving: false` is a reference: it shows the measured value and constrains nothing. `horizontal`
and `vertical` also take two points (level with / plumb with each other). Anywhere a point is
taken, a line's midpoint will do: `mid:<line id>`, worked out from its ends, never stored.

The geometry stored is the solved geometry, so opening a sketch shows it as it was; the server only
validates shape and bounds (no solving on the server).

## Solver (`lib/sketch/`, TypeScript, like the frame kernel)

- Variables: point x, y and circle radii. Each constraint is one or more residuals that are zero when
  it holds (e.g. length: |b − a| − L; angle: a rotation-invariant mix of cross and dot of the two
  directions; tangent line–circle: signed distance from the centre to the line − r, the side taken
  from the drawing).
- Damped Gauss–Newton with the **minimum-norm step** (Δ = Jᵀ(JJᵀ + λI)⁻¹(−F)): an under-constrained
  sketch moves as little as possible from where it is, so dragging and adding a dimension feel
  natural. Converged when every residual < 1e-9 mm; at most a few dozen iterations.
- **Degrees of freedom:** the null space of J at the solution (a small SVD). A variable is determined
  when no null-space direction moves it; a shape is black when all its variables are. Free DOF =
  variables − rank.
- **Conflicts:** residuals that won't go to zero; the constraints whose rows don't add rank and
  disagree are reported. Redundant but consistent ones (all three angles of a triangle) are allowed.
- Tests: classic problems with known answers (triangle from two sides and the included angle,
  rectangle fully defined by H/V + two dimensions, tangent line to a circle, equal radii, conflicting
  dimensions, a dragged under-constrained point staying put).

## Screens

- **Build → Sketches card:** each sketch with a small preview, its name and status; New sketch.
- **Sketch screen** (`/projects/{id}/sketch/{sketchId}`, full-screen like the 3D editor): SVG
  canvas with pan/zoom and a mm grid; toolbar (Select, Line, Rectangle, Circle, Arc, Dimension);
  constraint buttons for the selection; dimension labels you click to type a value; constraint
  glyphs (H, V, ∥, ⟂, =, ○) you can select and delete; status footer; undo/redo (the project's).
- **Phones:** view, pan/zoom, tap a dimension to change it.

## Phases

S0–S3 and most of S4 shipped together (2026-10-28). Left for later: arrows nudging points, a typed
length while drawing, label positions you can drag, and linking sketch lengths to parts.

- **S0 solver:** model types, residuals, solver, DOF and conflicts, measurements; tests.
- **S1 data and viewing:** backend model, the Build card, the sketch screen with pan/zoom,
  measurements, editing dimension values (works on phones).
- **S2 drawing:** line chains, rectangle, circle, arc; snapping with automatic constraints; select,
  drag (live solve), delete.
- **S3 dimensions and relations:** dimension tool (length, distance, angle, radius), relation
  buttons, glyphs, colours and status, conflicts.
- **S4 polish:** reference dimensions, show all measurements, previews, shortcuts, e2e.

## Sketches to parts, even spacing, grid (2026-10-28)

- **Lines as parts:** select lines (a whole rectangle counts as one piece, cut to its long side)
  → Make parts: material, assembly (or a new one), names, how many of each. `Part.sketch =
  {sketch_id, shape_id}`; every sketch edit re-syncs those parts' lengths in the same undo step
  (`lib/sketch/parts.ts`). Build shows the length as a link to the sketch; deleting the line or
  sketch keeps the part at its last length, unlinked. Lines cut as parts wear their label (B3).
- **Repeat with even gaps** (`lib/sketch/repeat.ts`): count, X or Y, and between two lines square
  to it, in a length, or with a set gap; ends equal to the gaps, flush, or set. Copies carry the
  group's relations; their sizes become "equal" to the original's (one number to change); each is
  pinned by its gap from the one before (or from the boundary). Placed once: changing the span
  or the item's size later doesn't re-spread them, and can push the last one past the boundary
  (repeat again). Ties across the repeat (a distance from the Y axis for an X repeat) aren't
  copied; if the original is held where it can't move into the first place, the repeat is refused.
- **Grid:** snapping on by default (G toggles, Alt places freely); size Auto (follows the zoom)
  or 1–100 mm, kept per browser. Points and axes win over the grid.
- **Sketches for assemblies** (`Sketch.assembly_id`): an assembly card shows its sketches (attached,
  or ones its parts are cut from); attach from the assembly menu or the sketch's For picker.
  Copies (duplicate project/template) keep the attachment; duplicated parts and assemblies don't
  follow the sketch.

## Relations, helpers, dragging (2026-10-29)

- **Midpoints:** a line's middle (▲, shown on the line under the pointer and on selected lines)
  is a point to relate, dimension, draw from and drop onto (`mid:<line>` refs; drawing or dropping
  onto one adds a `midpoint` relation, since a worked-out point can't be merged into). Picked on
  its own it stands for its line (`acting()`), so clicking a line's middle still selects the line.
- **More relations:** points aligned horizontally / vertically (any number, to the first),
  collinear lines (or a line on an axis), symmetric (two points and a line, or two lines and a
  mirror line: the helper one if there is one; a shared end goes on the mirror), concentric
  circles, and horizontal / vertical / parallel / equal for several lines at once.
- **Helper (construction) lines and circles** (X): dashed, not parts (Make parts skips them; a
  linked part unlinks), and their own freedom doesn't count: "fully defined" is about the
  drawing (the freedom is measured on the drawing's points only, held by one of them).
- **Driven lengths:** lines whose length the rest decides (`SolveResult.driven`) show it in grey,
  unless it only repeats a parallel side's dimension (a rectangle's other side).
- **Dragging:** a dragged shape is held at the pointer when the constraints allow; otherwise it
  starts there and is pulled back only as far as it must (dragged points weigh 20× the rest), so
  a line attached at one end swings round it instead of not moving. Dragging one of several
  selected moves them all.
- **Measure** (Q): pick one thing (a line's length and slope, a circle's size, a point's X and
  Y) or two (distance, square distance to a line, angle and its other side, parallel gap, centre
  and edge distances) and read it off; nothing is added. "Add as dimension" keeps it. "Show all
  measurements" (M) also shows the angles where lines meet, leaving out right angles, straight
  joins and ones already dimensioned (`view.ts`: `readings`, `jointAngles`).


## Beams (2026-11-28)

Most lines in a sketch stand for a board or a bar. A line can be a **beam**: it keeps everything a
line has (dimensions, relations, dragging) and is drawn as a board of a catalog profile, with its
corners worked out at whatever angle the lines meet. It is the 3D frame module flattened into the
sketch, without leaving the sketch. Decisions: butt joints by default; beams first, parts as a
separate step (Make parts); a new beam shows its narrow side ("on edge").

- **Data:** `SketchLine.beam = { item_id, side, face } | null`. `side`: `auto` (inside a closed
  shape, centred on a line on its own), `center`, `left` / `right` of the line looking from a to b.
  `face`: `edge` (the profile's narrow side across the drawing) or `flat` (its wide side).
- **Geometry** (`lib/sketch/beams.ts`): beams that share an end, or end on another's middle, form a
  flat frame (nodes at z = 0) solved by the frame kernel, so joints follow the 3D editor's rules (butt,
  the longer bar running through, T-joints into the face). Each beam is a solid rectangle of its
  width and thickness. One difference from the kernel: where two boards meet at an angle that isn't
  square, the through board is cut flush with the other's outer edge (the kernel ends it square at
  the corner, a notch in a drawing); its long point, short point and end cuts are measured again.
- **Screen:** boards are drawn under their lines (wood or steel colour); clicking a board selects
  its line. Beam (B) on selected lines makes them beams with the sketch's last beam material (asks
  for one the first time) or, if all are beams, back to lines; the Beam panel sets material, face
  and side (Auto · Centred · One side, with a flip), and shows the cut (long and short point, end
  angles). Helpers can't be beams.

Phases:
1. **Beams draw** (done): data, the kernel adapter, boards on the canvas, the panel.
2. **Corners** (done): `Sketch.joints = [{ point, kind: butt | miter, through }]`, unset = butt with
   the longest through. A mark just inside each corner where two or more boards end (not a
   straight run, not an end on another board's middle) steps through: each board running through,
   then a miter (two or three boards), then back to the default (stored as no joint). Joints on
   points or boards that are gone are dropped (editor and server). Boards show their cut length and
   end angles when selected or with all measurements on; the kernel's warnings show under the
   sketch's status, naming the lines.
3. **Parts** (done): a part cut to a beam is its board: length = LP, `short_mm` = SP, `cuts` = both
   ends, material = the beam's (Make parts asks for a material only for plain lines; a loop of beams
   is four parts, not one piece). `syncParts(content, id, boards)` updates them on every sketch
   edit in the editor, which has the catalog; where it can't work boards out (merges, deleting a
   sketch) beam parts keep their last values. A beam made a line again gives square ends at the
   line's length. The server keeps `short_mm` and `cuts` only on parts linked to a sketch beam
   (other typed parts still can't carry angles). Build marks angled sketch parts with ∠ (the
   tooltip lists the cuts); the plan, shop sheet and cutting diagrams show the angles.
4. **Later:** inner-edge measurements, dimensions to a board's other edge, open as a 3D frame.
