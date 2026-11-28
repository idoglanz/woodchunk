import { expect, test } from "@playwright/test";

test("plan a build from scratch: build → buy", async ({ page }, info) => {
  const email = `e2e-${info.project.name}-${Date.now()}@test.dev`;
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();

  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("button", { name: "Blank" }).click();
  await page.getByLabel("Name").fill("E2E bench");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByLabel("Project name")).toHaveValue("E2E bench");

  await page.getByRole("button", { name: "Add assembly" }).first().click();
  await page.getByRole("button", { name: "Add part" }).click();
  await page.getByLabel("A1 name").fill("Leg");
  await page.getByLabel("A1 name").press("Enter");
  await page.getByRole("button", { name: "A1 material" }).click();
  await page.getByLabel("Search catalog").fill("44 100 rough");
  await page.getByLabel("Search catalog").press("Enter");
  const qty = page.getByLabel("A1 quantity", { exact: true });
  await qty.fill("3");
  await qty.press("Enter");
  await page.getByRole("button", { name: "Increase A1 quantity" }).click();
  await expect(qty).toHaveValue("4");
  await page.getByLabel("A1 length").fill("75cm");
  await page.getByLabel("A1 length").press("Enter");
  await expect(page.getByText("Saved")).toBeVisible();
  await expect(page.getByLabel("A1 length")).toHaveValue("750");

  // The cutting plan sits beside the parts on desktop and in a bottom drawer on phones.
  if (info.project.name === "phone") await page.getByRole("button", { name: "Show cutting plan" }).click();
  const plan = page.getByRole(info.project.name === "phone" ? "region" : "complementary", { name: "Cutting plan" });
  await expect(plan.getByRole("heading", { name: "Lumber" })).toBeVisible();
  await expect(plan.getByText("Optimal").first()).toBeVisible();
  if (info.project.name === "phone") await page.getByRole("button", { name: "Hide cutting plan" }).click();
  await qty.press("ArrowDown");
  await expect(qty).toHaveValue("3");
  await page.getByRole("button", { name: "Increase A1 quantity" }).click();
  await expect(qty).toHaveValue("4");

  // Phones switch views from the bottom tab bar; wider screens from the tabs at the top.
  await page.getByRole(info.project.name === "phone" ? "link" : "tab", { name: "Buy" }).click();
  await expect(page.getByText("50 × 100 whitewood, rough (44 × 100 net)").first()).toBeVisible();
  await page.getByRole("button", { name: "Mark as bought" }).click();
  await expect(page.getByText(/Bought on/)).toBeVisible();
  await expect(page.getByText("Nothing more to buy")).toBeVisible();
});

test("design a frame in 3D: template → cut list → parameters → Build", async ({ page }, info) => {
  const email = `e2e-frame-${info.project.name}-${Date.now()}@test.dev`;
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("button", { name: "Blank" }).click();
  await page.getByLabel("Name").fill("E2E frame");
  await page.getByRole("button", { name: "Create" }).click();

  await page.getByRole("button", { name: "Draw a frame" }).click();
  await expect(page.getByRole("radio", { name: /Table/ })).toBeChecked();
  await page.getByRole("button", { name: "Create frame" }).click();
  await expect(page).toHaveURL(/\/frame\//);

  // Outside dimensions 1200 × 600 × 750 in 40 mm tube: aprons stop at the legs' inner faces.
  const cut = page.getByRole("complementary", { name: "Frame details" });
  await expect(cut.getByText("2 × 1120 mm")).toBeVisible();
  await expect(cut.getByText("4 × 750 mm")).toBeVisible();
  await expect(cut.getByText("2 × 520 mm")).toBeVisible();
  await expect(page.locator("canvas")).toBeVisible();

  if (info.project.name === "desktop") {
    // Change the width on the model itself.
    await page.getByRole("button", { name: "Width 1200 mm, click to change" }).click();
    const onModel = page.locator('input[aria-label="Width"]').last();
    await onModel.fill("1500");
    await onModel.press("Enter");
    await expect(cut.getByText("2 × 1420 mm")).toBeVisible();

    // Draw a 500 mm bar on the floor: L, click, point the way, type the length, Enter.
    const box = (await page.locator("canvas").boundingBox())!;
    await page.keyboard.press("l");
    await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.82);
    await page.mouse.click(box.x + box.width * 0.15, box.y + box.height * 0.82);
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.84, { steps: 6 });
    await page.keyboard.type("500");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    const row = cut.locator("li button", { hasText: "1 × 500 mm" });
    await expect(row).toBeVisible();

    // Select it from the cut list and delete it.
    await row.click();
    await page.keyboard.press("Delete");
    await expect(row).toHaveCount(0);

    // Front view: flat, with every bar's length on the drawing; typing one resizes the frame (W).
    await page.getByRole("tab", { name: "Front" }).click();
    await expect(page.getByText(/Drawing on front face/)).toBeVisible();
    await page.getByRole("button", { name: /^Apron length 1500 mm/ }).first().click();
    const len = page.getByLabel("Apron length", { exact: true });
    await len.fill("1300");
    await len.press("Enter");
    await expect(cut.getByText("2 × 1220 mm")).toBeVisible();
    await page.getByRole("button", { name: "Back to the 3D view" }).click();
    await expect(page.getByText(/Drawing on front face/)).toHaveCount(0);
  }
  const wide = info.project.name === "desktop" ? "1220" : "1120";

  await page.getByRole("link", { name: "Back to Build" }).click();
  await expect(page.getByText(`2 × ${wide} mm`).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit in 3D" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add part" })).toHaveCount(0);
  await expect(page.getByText("Saved")).toBeVisible();
});

test("sketch: draw roughly, pin sizes, read off the rest", async ({ page }, info) => {
  const email = `e2e-sketch-${info.project.name}-${Date.now()}@test.dev`;
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("button", { name: "Blank" }).click();
  await page.getByLabel("Name").fill("E2E sketch");
  await page.getByRole("button", { name: "Create" }).click();

  // From the project's New menu (Build's Sketches card has the same button).
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sketch" }).click();
  await expect(page).toHaveURL(/\/sketch\//);
  await expect(page.getByText("Empty: draw something to start.")).toBeVisible();

  if (info.project.name !== "desktop") {
    // The project header fits the phone: nothing to scroll sideways.
    await page.getByRole("link", { name: "Back to Build" }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole("link", { name: /^Sketch 1/ }).first().click();
    // Phones look and change numbers; drawing needs a bigger screen.
    await expect(page.getByText(/To draw, open the sketch on a larger screen/)).toBeVisible();
    await expect(page.getByRole("radio", { name: "Line" })).toHaveCount(0);
    return;
  }

  const box = (await page.getByRole("img", { name: "Sketch" }).boundingBox())!;
  const at = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y);
  // A rough rectangle, and a diagonal corner to corner (the clicks snap to the corners).
  await page.getByRole("radio", { name: "Rectangle" }).click();
  await at(200, 420);
  await at(520, 220);
  await expect(page.getByText(/2 more dimensions or relations/)).toBeVisible();
  await page.getByRole("radio", { name: "Line" }).click();
  await at(201, 419);
  await at(519, 221);

  // Dimension the bottom, the left side and the diagonal (already decided: worked out).
  await page.getByRole("radio", { name: "Dimension" }).click();
  for (const [x, y] of [[360, 420], [200, 320], [360, 320]]) {
    await at(x, y);
    await page.keyboard.press("Enter");
    if (await page.getByLabel("Value").count()) await page.getByLabel("Value").press("Escape");
  }
  const dims = page.getByRole("region", { name: "Dimensions" });
  const saved = page.waitForResponse((r) => r.request().method() === "PUT" && r.ok() && (r.request().postData() ?? "").includes('"value":600'));
  for (const [name, value] of [["Line 1 length", "1200"], ["Line 4 length", "600"]]) {
    await dims.getByRole("button", { name: new RegExp(`^${name}:`) }).click();
    await dims.getByLabel("Value").fill(value);
    await dims.getByLabel("Value").press("Enter");
  }
  await expect(page.getByText("Fully defined: every size is pinned down.")).toBeVisible();
  const diagonal = dims.getByRole("button", { name: "Line 5 length: 1341.6 mm, worked out" });
  await expect(diagonal).toBeVisible();

  // Measure: the angle between the bottom and the diagonal, and nothing added to the sketch.
  // (Pinning the sizes moved the corners: read where they are now.)
  const cs = await page.locator('svg[aria-label="Sketch"] circle[r="3.2"]').evaluateAll((els) => els.map((c) => [+c.getAttribute("cx")!, +c.getAttribute("cy")!]));
  const [x0, x1] = [Math.min(...cs.map((c) => c[0])), Math.max(...cs.map((c) => c[0]))];
  const [y0, y1] = [Math.min(...cs.map((c) => c[1])), Math.max(...cs.map((c) => c[1]))];
  await page.keyboard.press("q");
  await at(x0 + (x1 - x0) * 0.75, y1);
  await expect(page.getByRole("status")).toContainText("Length 1200 mm");
  await at(x0 + (x1 - x0) * 0.3, y1 - (y1 - y0) * 0.3);
  const read = page.getByRole("status").filter({ hasText: "The other way" });
  await expect(read).toContainText("Angle 26.6°");
  await expect(read).toContainText("The other way 153.4°");
  await expect(dims.getByRole("listitem")).toHaveCount(3);
  // Shown all, the angles where lines meet are there too.
  await page.keyboard.press("Escape");
  await page.keyboard.press("m");
  await expect(page.getByRole("button", { name: "26.6°", exact: true }).first()).toBeVisible();
  await page.keyboard.press("m");

  // Saved with the project.
  await saved;
  await page.reload();
  await expect(diagonal).toBeVisible();
  // A rectangle typed from the origin is held in place: fully defined.
  await page.getByRole("link", { name: "Back to Build" }).click();
  await expect(page.getByText("Fully defined")).toBeVisible();
  await page.getByRole("button", { name: "New sketch" }).click();
  await page.getByRole("radio", { name: "Rectangle" }).click();
  const box2 = (await page.getByRole("img", { name: "Sketch" }).boundingBox())!;
  await page.mouse.click(box2.x + box2.width / 2, box2.y + box2.height / 2); // the origin
  await page.mouse.move(box2.x + box2.width / 2 + 100, box2.y + box2.height / 2 - 100);
  await page.keyboard.type("1200x600");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Fully defined: every size is pinned down.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Dimensions" }).getByRole("button", { name: "Line 2 length: 600 mm" })).toBeVisible();

  // Keyboard: ? lists the shortcuts; a free line drawn, then Shift+H makes it level and an arrow nudges it.
  await page.keyboard.press("?");
  await expect(page.getByText("Nudge 1 mm (Shift: 10 mm)")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("l");
  // (Clear of the toolbar along the top.)
  await page.mouse.click(box2.x + 60, box2.y + 160);
  await page.mouse.click(box2.x + 260, box2.y + 140);
  await page.keyboard.press("Escape");
  await page.keyboard.press("v");
  await page.mouse.click(box2.x + 160, box2.y + 150);
  await page.keyboard.press("Shift+H");
  // The relations list starts closed.
  await page.getByRole("region", { name: "Relations" }).getByRole("button", { name: /^Relations/ }).click();
  await expect(page.getByRole("region", { name: "Relations" }).getByText("Line 5 horizontal")).toBeVisible();

  // Midpoints: the free line's middle lined up under the middle of the rectangle's top.
  const corners = await page.locator('svg[aria-label="Sketch"] circle').evaluateAll((cs) =>
    cs.map((c) => ({ x: +c.getAttribute("cx")!, y: +c.getAttribute("cy")!, r: +c.getAttribute("r")! })));
  const origin = corners.find((c) => c.r === 5)!;
  const topLeft = corners.find((c) => c.r !== 5 && Math.abs(c.x - origin.x) < 0.5 && c.y < origin.y - 1)!;
  const topRight = corners.filter((c) => Math.abs(c.y - topLeft.y) < 0.5).reduce((p, c) => (c.x > p.x ? c : p));
  const topMid = (topLeft.x + topRight.x) / 2;
  const ends = corners.filter((c) => c.r !== 5 && c !== topLeft && c !== topRight && Math.abs(c.y - origin.y) > 0.5);
  const lineMid = { x: (ends[0].x + ends[1].x) / 2, y: (ends[0].y + ends[1].y) / 2 };
  await page.mouse.click(box2.x + lineMid.x, box2.y + lineMid.y); // the free line's middle: its midpoint
  await page.keyboard.down("Shift");
  await page.mouse.click(box2.x + topMid, box2.y + topLeft.y);
  await page.keyboard.up("Shift");
  await expect(page.getByRole("region", { name: "Selection" }).getByRole("heading")).toHaveText("Line 5 midpoint, Line 3 midpoint");
  await page.keyboard.press("Shift+V");
  await expect(page.getByRole("region", { name: "Relations" }).getByText("Line 5 midpoint plumb with Line 3 midpoint")).toBeVisible();
  await expect(page.getByText(/more dimensions or relations to pin it down/)).toBeVisible();
  // As helpers, the shape it's part of needs no pinning: fully defined again.
  await page.mouse.dblclick(box2.x + topMid, box2.y + lineMid.y); // (moved under the top's middle)
  await page.keyboard.press("x");
  await expect(page.getByText("Fully defined: every size is pinned down.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Make drawing/ })).toBeVisible();
});

test("sketch to parts: slats repeated with even gaps, cut as parts that follow the sketch", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "drawing needs a bigger screen");
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(`e2e-slats-${Date.now()}@test.dev`);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("button", { name: "Blank" }).click();
  await page.getByLabel("Name").fill("E2E slats");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "New sketch" }).click();

  const svg = page.getByRole("img", { name: "Sketch" });
  const box = (await svg.boundingBox())!;
  const corners = () => svg.evaluate((el) => [...el.querySelectorAll("circle")].filter((c) => c.getAttribute("r") === "3.2")
    .map((c) => [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))]));
  // A 1200 × 600 frame from the origin.
  await page.keyboard.press("r");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 - 80);
  await page.keyboard.type("1200x600");
  await page.keyboard.press("Enter");
  await page.keyboard.press("f");
  let pts = await corners();
  const [left, right] = [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0]))];
  const [top, bottom] = [Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
  // One 50 × 600 slat standing on the X axis.
  await page.keyboard.press("r");
  await page.mouse.click(box.x + left + (right - left) * 0.1, box.y + bottom);
  await page.mouse.move(box.x + left + (right - left) * 0.3, box.y + top);
  await page.keyboard.type("50x600");
  await page.keyboard.press("Enter");
  await page.keyboard.press("v");
  pts = await corners();
  const slatRight = Math.max(...pts.map((p) => p[0]).filter((x) => x > left + 1 && x < right - 1));
  await page.mouse.dblclick(box.x + slatRight, box.y + (top + bottom) / 2);

  // Seven between the sides, with even gaps: (1200 − 7 × 50) / 8.
  await page.getByRole("button", { name: "Repeat", exact: true }).click();
  await page.getByRole("textbox", { name: "How many in all" }).fill("7");
  await page.getByRole("textbox", { name: "How many in all" }).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Gap between" })).toContainText("106.3 mm");
  await page.getByRole("button", { name: "Repeat ×7" }).click();
  await expect(page.getByText("Fully defined: every size is pinned down.")).toBeVisible();

  // Everything as parts: the frame's long side and seven slats.
  await page.keyboard.press("ControlOrMeta+a");
  await page.getByRole("button", { name: "Make parts" }).click();
  await page.getByRole("button", { name: "Material for the parts" }).click();
  await page.getByLabel("Search catalog").fill("44 100 rough");
  await page.getByLabel("Search catalog").press("Enter");
  await page.getByRole("button", { name: "Add 8 parts" }).click();
  await page.keyboard.press("Escape");
  // Each rectangle is one part: nothing left to make (their other sides are covered).
  await expect(page.getByRole("region", { name: "Parts" })).toContainText("Every line is a part.");

  // Shorter slats in the sketch: the parts follow.
  await page.getByRole("button", { name: /^Line 6 length:/ }).click();
  await page.getByRole("region", { name: "Dimensions" }).getByLabel("Value").fill("550");
  await page.getByRole("region", { name: "Dimensions" }).getByLabel("Value").press("Enter");
  await page.getByRole("link", { name: "Back to Build" }).click();
  await expect(page.getByRole("link", { name: /length 550 mm, from a sketch/ })).toHaveCount(7);
  await expect(page.getByRole("link", { name: /length 1200 mm, from a sketch/ })).toHaveCount(1);
  // The new assembly is the sketch's: it shows on its card, one click back to the drawing.
  await page.getByRole("link", { name: /^Sketch 1/ }).first().click();
  await expect(page.getByLabel("Assembly this sketch is for")).toHaveValue(/.+/);
});

test("sketch beams: lines drawn as boards, cut where they meet", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "drawing needs a bigger screen");
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(`e2e-beams-${Date.now()}@test.dev`);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("button", { name: "Blank" }).click();
  await page.getByLabel("Name").fill("E2E beams");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "New sketch" }).click();

  const svg = page.getByRole("img", { name: "Sketch" });
  const box = (await svg.boundingBox())!;
  // A 1200 × 600 frame from the origin.
  await page.keyboard.press("r");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 - 80);
  await page.keyboard.type("1200x600");
  await page.keyboard.press("Enter");
  await page.keyboard.press("f");
  await page.keyboard.press("v");

  // All four sides as beams: the first one needs a material.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("b");
  await page.getByRole("button", { name: "Beam material" }).click();
  await page.getByLabel("Search catalog").fill("44 100 rough");
  await page.getByLabel("Search catalog").press("Enter");
  await expect(svg.locator("polygon")).toHaveCount(4);

  // On edge (44 across), inside the frame: the long sides run through, the short ones fit between.
  const pts = await svg.evaluate((el) => [...el.querySelectorAll("circle")].filter((c) => c.getAttribute("r") === "3.2")
    .map((c) => [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))]));
  const left = Math.min(...pts.map((p) => p[0]));
  const [top, bottom] = [Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
  await page.mouse.click(box.x + left, box.y + (top + bottom) / 2);
  const panel = page.getByRole("region", { name: "Selection" });
  await expect(panel).toContainText("Cut 512 mm");
  // Flat shows the 100 face; the length between the rails stays the same.
  await panel.getByRole("tab", { name: "Flat" }).click();
  await expect(panel).toContainText("100 × 44 mm");
  await expect(panel).toContainText("Cut 512 mm");

  // The boards as parts, each from its own material: rails 1200, sides 512 between them.
  await page.getByRole("region", { name: "Parts" }).getByRole("button", { name: "Make 4 parts from the sketch" }).click();
  await expect(page.getByText("Cut from each beam's own material")).toBeVisible();
  await page.getByRole("button", { name: "Add 4 parts" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Back to Build" }).click();
  await expect(page.getByRole("link", { name: /length 1200 mm, from a sketch/ })).toHaveCount(2);
  await expect(page.getByRole("link", { name: /length 512 mm, from a sketch/ })).toHaveCount(2);
  // On the shop sheet, a part opens enlarged: drawn, with its sizes.
  await page.getByRole("tab", { name: "Shop sheet" }).click();
  await page.getByRole("button", { name: /^Show A\d drawn$/ }).first().click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByRole("img")).toBeVisible();
  await expect(detail).toContainText(/(1200|512) mm/);
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Build" }).click();
  await page.getByRole("link", { name: /^Sketch 1/ }).first().click();
  await expect(svg.locator("polygon")).toHaveCount(4);
  // A corner's mark steps through the ways its boards meet: each one through, then a miter.
  await expect(page.getByRole("button", { name: /^Butt joint/ })).toHaveCount(4);
  const saved = page.waitForResponse((r) => r.request().method() === "PUT" && r.ok() && (r.request().postData() ?? "").includes('"kind":"miter"'));
  for (let i = 0; i < 3 && !(await page.getByRole("button", { name: /^Miter joint/ }).count()); i++) {
    await page.getByRole("button", { name: /^Butt joint/ }).first().click();
  }
  await expect(page.getByRole("button", { name: /^Miter joint/ })).toHaveCount(1);
  await saved;
  await page.reload();
  await expect(page.getByRole("button", { name: /^Miter joint/ })).toHaveCount(1);

  // Back to a line: three boards left.
  await page.mouse.click(box.x + left, box.y + (top + bottom) / 2);
  await panel.getByRole("button", { name: "Back to a line" }).click();
  await expect(svg.locator("polygon")).toHaveCount(3);
});
