// Playbook §2 (volunteer sign-in) and §4: the queue, visitor detail and printing.

import { test, expect } from "./support/fixtures.js";
import {
  checkIn,
  checkInRows,
  createEvent,
  getAttendee,
  getWorkOrder,
  localVolunteerPassword,
  markPrinted,
  updateAttendee,
  updateEvent,
  updateWorkOrder,
} from "./support/stack.js";

// ── Volunteer sign-in ──

test("volunteer password gate: wrong, then right, then reload and logout", async ({ page }) => {
  await page.goto("/admin");
  const password = page.getByLabel("Volunteer password");
  await password.fill("definitely-wrong");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("Incorrect password.")).toBeVisible();
  await password.fill("x");
  await expect(page.getByText("Incorrect password.")).toHaveCount(0);

  await password.fill(localVolunteerPassword());
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("Volunteer account")).toBeVisible();
  await expect(page.getByRole("button", { name: "Queue", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Metrics", exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Volunteer account")).toBeVisible();

  await page.getByRole("button", { name: /Logout/ }).click();
  await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
});

// ── Queue list ──

const chip = (page, label) => page.getByRole("button", { name: new RegExp(`^${label} \\(\\d+\\)$`) });

test("queue lists visitors newest first with counts, chips and contact line", async ({ page, event, asVolunteer }) => {
  const a = await checkIn(event.id, {
    firstName: "E2E Alice", email: "alice@example.com", phone: "4085550101", zip: "95035",
    items: [{ name: "E2E Lamp", description: "x" }, { name: "E2E Toaster", description: "y" }],
  });
  await checkIn(event.id, { firstName: "E2E Bob", zip: "94040", items: [{ name: "E2E Bike", description: "z" }] });

  await asVolunteer(`/admin?event=${event.id}`);
  await expect(page.getByText(`2 clients`)).toBeVisible();
  await expect(page.getByText("(2 waiting)")).toBeVisible();
  await expect(chip(page, "All")).toHaveText("All (3)");
  await expect(chip(page, "Submitted")).toHaveText("Submitted (3)");
  for (const label of ["Checked-In", "With Fixer", "Completed", "Cancelled"]) {
    await expect(chip(page, label)).toHaveText(`${label} (0)`);
  }

  const names = page.getByText(/^E2E (Alice|Bob) Tester$/);
  await expect(names).toHaveText(["E2E Bob Tester", "E2E Alice Tester"]);
  await expect(page.getByText("alice@example.com · 4085550101 · 95035")).toBeVisible();
  await expect(page.getByText(`${a.baseCode}-1`)).toBeVisible();
  await expect(page.getByText("P2", { exact: true })).toBeVisible();
});

test("a new check-in appears live without reloading", async ({ page, event, asVolunteer }) => {
  await checkIn(event.id, { firstName: "E2E First" });
  await asVolunteer(`/admin?event=${event.id}`);
  await expect(page.getByText("E2E First Tester")).toBeVisible();
  await checkIn(event.id, { firstName: "E2E Live" });
  await expect(page.getByText("E2E Live Tester")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("2 clients")).toBeVisible();
});

test("search matches name, email, phone, zip, code and item, case-insensitively", async ({ page, event, asVolunteer }) => {
  const a = await checkIn(event.id, {
    firstName: "E2E Alice", email: "alice@example.com", phone: "4085550101", zip: "95035",
    items: [{ name: "E2E Toaster", description: "x" }],
  });
  await checkIn(event.id, { firstName: "E2E Bob", zip: "94040", items: [{ name: "E2E Bike", description: "z" }] });
  await asVolunteer(`/admin?event=${event.id}`);

  const search = page.getByPlaceholder("Search by name, email, phone, ID, item, or fixer...");
  for (const q of ["e2e alice", "ALICE@EXAMPLE", "555010", "95035", `${a.baseCode}-1`.toLowerCase(), "toaster"]) {
    await search.fill(q);
    await expect(page.getByText("E2E Alice Tester")).toBeVisible();
    await expect(page.getByText("E2E Bob Tester")).toHaveCount(0);
  }
  await search.fill("zzzz-no-match");
  await expect(page.getByText("No results found.")).toBeVisible();
  await search.fill("");
  await chip(page, "Completed").click();
  await expect(page.getByText("No clients in this category.")).toBeVisible();
});

test("search matches the fixer's name, which shows on the item once a fixer has it", async ({ page, event, asVolunteer }) => {
  const a = await checkIn(event.id, { firstName: "E2E Alice" });
  const b = await checkIn(event.id, { firstName: "E2E Bob" });
  const c = await checkIn(event.id, { firstName: "E2E Cara" });
  const d = await checkIn(event.id, { firstName: "E2E Dan" });
  for (const { orders } of [a, b, c]) await markPrinted(orders[0].id);
  await updateWorkOrder(a.orders[0].id, { status: "assigned", fixer_name: "Maria G." });
  await updateWorkOrder(b.orders[0].id, { status: "completed", outcome: "Fixed", fixer_name: "Maria" });
  // Back on the board after an undone outcome: the name is kept, but nobody has it.
  await updateWorkOrder(c.orders[0].id, { fixer_name: "Maria" });
  // A canceled item keeps its fixer's name too.
  await updateWorkOrder(d.orders[0].id, { status: "canceled", cancel_reason: "Other", fixer_name: "Sam" });
  await asVolunteer(`/admin?event=${event.id}`);

  const names = page.getByText(/^E2E (Alice|Bob|Cara|Dan) Tester$/);
  await expect(names).toHaveCount(4);
  const search = page.getByPlaceholder("Search by name, email, phone, ID, item, or fixer...");
  await search.fill("MARIA");
  await expect(names).toHaveText(["E2E Bob Tester", "E2E Alice Tester"]);
  await expect(page.getByText("Currently with Maria G.", { exact: true })).toBeVisible();
  await expect(page.getByText("Completed by Maria", { exact: true })).toBeVisible();

  await chip(page, "With Fixer").click();
  await expect(names).toHaveText(["E2E Alice Tester"]);
  await chip(page, "All").click();

  await search.fill("sam");
  await expect(names).toHaveText(["E2E Dan Tester"]);
  await expect(page.getByText("Was with Sam", { exact: true })).toBeVisible();
});

test("switching events reloads the list for that event", async ({ page, event, asVolunteer }) => {
  const other = await createEvent();
  await checkIn(event.id, { firstName: "E2E Here" });
  await checkIn(other.id, { firstName: "E2E There" });
  await asVolunteer(`/admin?event=${event.id}`);
  await expect(page.getByText("E2E Here Tester")).toBeVisible();
  await page.locator("select").first().selectOption(other.id);
  await expect(page.getByText("E2E There Tester")).toBeVisible();
  await expect(page.getByText("E2E Here Tester")).toHaveCount(0);
});

// ── Visitor detail ──

async function openVisitor(page, asVolunteer, eventId, name) {
  await asVolunteer(`/admin?event=${eventId}`);
  await openFromQueue(page, name);
}

// Opens a client from the queue and waits for their items: "← Queue" replaces
// "Loading..." once they're in. Until then leaving can't warn about them.
async function openFromQueue(page, name) {
  await page.getByText(name).click();
  await expect(page.getByRole("button", { name: "← Queue" })).toBeVisible();
}

test("editing the client saves on blur and shows on the queue", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, { firstName: "E2E Edit" });
  await openVisitor(page, asVolunteer, event.id, "E2E Edit Tester");
  await page.getByLabel("Last Name").fill("Tester2");
  await page.getByLabel("Zip Code").click();
  await expect(page.getByText("Saved")).toBeVisible();
  await expect.poll(async () => (await getAttendee(v.attendee.id)).last_name).toBe("Tester2");
  await page.getByRole("button", { name: "← Queue" }).click();
  await page.getByRole("button", { name: "Back to Queue without printing" }).click();
  await expect(page.getByText("E2E Edit Tester2")).toBeVisible();
});

test("volunteer flag toggles the VOL tag", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, { firstName: "E2E Vol" });
  await openVisitor(page, asVolunteer, event.id, "E2E Vol Tester");
  // The box is controlled by the saved row, so it flips once the save lands.
  await page.getByLabel("Client is a volunteer").click();
  await expect(page.getByLabel("Client is a volunteer")).toBeChecked();
  await expect(page.getByText("VOL", { exact: true })).toBeVisible();
  await expect.poll(async () => (await getAttendee(v.attendee.id)).is_volunteer).toBe(true);
  await page.getByRole("button", { name: "← Queue" }).click();
  await page.getByRole("button", { name: "Back to Queue without printing" }).click();
  await expect(page.getByText("VOL", { exact: true })).toBeVisible();
});

test("detail shows email, phone and weight per the event's current settings", async ({ page, event, asVolunteer }) => {
  await checkIn(event.id, { firstName: "E2E Settings" });
  await updateEvent(event.id, { collect_email: false, collect_phone: false, collect_weight: false });
  await openVisitor(page, asVolunteer, event.id, "E2E Settings Tester");
  await expect(page.getByLabel("Email")).toHaveCount(0);
  await expect(page.getByLabel("Cell Phone")).toHaveCount(0);
  await expect(page.getByLabel("Weight (kg)")).toHaveCount(0);

  await updateEvent(event.id, { collect_email: true, collect_phone: true, collect_weight: true });
  await page.reload();
  await page.getByText("E2E Settings Tester").click();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Cell Phone")).toBeVisible();
  await expect(page.getByLabel("Weight (kg)")).toBeVisible();
});

test("item edits and weights save; a cleared weight stores nothing", async ({ page, asVolunteer }) => {
  const event = await createEvent({ collect_weight: true });
  const v = await checkIn(event.id, {
    firstName: "E2E Items",
    items: [{ name: "E2E Lamp", description: "x" }, { name: "E2E Fan", description: "y" }],
  });
  await openVisitor(page, asVolunteer, event.id, "E2E Items Tester");

  await page.getByLabel("Item Name").first().fill("E2E Desk Lamp");
  await page.getByLabel("Issue").first().fill("Flickers badly");
  await page.getByLabel("Weight (kg)").first().fill("2.5");
  await page.getByLabel("Weight (kg)").nth(1).fill("1.2");
  await page.getByLabel("First Name").click(); // blur
  await expect.poll(async () => getWorkOrder(v.orders[0].id)).toMatchObject({
    item_name: "E2E Desk Lamp", description: "Flickers badly", weight_kg: 2.5,
  });
  await expect.poll(async () => (await getWorkOrder(v.orders[1].id)).weight_kg).toBe(1.2);

  // A number input won't take letters; clearing it means "not weighed".
  await page.getByLabel("Weight (kg)").nth(1).fill("");
  await page.getByLabel("First Name").click();
  await expect.poll(async () => (await getWorkOrder(v.orders[1].id)).weight_kg).toBe(null);
});

test("a weight that can't be saved is named, keeps nothing else from saving, and blocks printing", async ({ page, asVolunteer }) => {
  const event = await createEvent({ collect_weight: true });
  const v = await checkIn(event.id, {
    firstName: "E2E Heavy",
    items: [{ name: "E2E Lamp", description: "x" }, { name: "E2E Fan", description: "y" }],
  });
  await openVisitor(page, asVolunteer, event.id, "E2E Heavy Tester");
  const alert = page.getByRole("alert");
  const weight = page.getByLabel("Weight (kg)").first();

  await weight.fill("12000");
  await weight.blur();
  await expect(alert).toHaveText("Couldn't save the weight of E2E Lamp. Weight must be between 0 and 9999.99 kg.");

  await page.getByLabel("Category").first().selectOption("Electronics");
  await page.getByLabel("Category").nth(1).selectOption("Mechanical");
  await expect.poll(async () => (await getWorkOrder(v.orders[0].id)).category).toBe("Electronics");
  await expect.poll(async () => (await getWorkOrder(v.orders[1].id)).category).toBe("Mechanical");

  const approve = page.getByRole("button", { name: "Approve & Print All Tickets" });
  await approve.click();
  await expect(alert).toContainText("Couldn't save the weight of E2E Lamp, so nothing was printed.");
  await expect(alert).not.toContainText("connection");
  await expect(page.locator(".print-ticket")).toHaveCount(0);
  expect((await getWorkOrder(v.orders[0].id)).weight_kg).toBe(null);

  await weight.fill("12");
  await approve.click();
  await expect(page.locator(".print-ticket")).toHaveCount(2);
  expect((await getWorkOrder(v.orders[0].id)).weight_kg).toBe(12);
});

test("the Add Item form refuses a weight that can't be saved", async ({ page, asVolunteer }) => {
  const event = await createEvent({ collect_weight: true });
  await checkIn(event.id, { firstName: "E2E HeavyExtra" });
  await openVisitor(page, asVolunteer, event.id, "E2E HeavyExtra Tester");
  await page.getByRole("button", { name: "Add one more item", exact: true }).click();
  await page.getByLabel("Item Name").last().fill("E2E Anvil");
  await page.getByLabel("Category").last().selectOption("Mechanical");
  await page.getByLabel("Issue").last().fill("Dented");
  await page.getByLabel("Weight (kg)").last().fill("12000");
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(page.getByRole("alert")).toHaveText("Weight must be between 0 and 9999.99 kg.");
  await page.getByLabel("Weight (kg)").last().fill("120");
  await page.getByRole("button", { name: "Save item" }).click();

  await expect(page.getByLabel("Item Name")).toHaveCount(2);
});

// ── Approve & Print ──

// Presses Print on the preview and waits for the (stubbed) print dialog, which
// opens only once the items are saved as Checked-In.
async function pressPrint(page) {
  const before = await page.evaluate(() => window.__printCalls);
  await page.getByRole("button", { name: "🖨️ Print" }).click();
  await expect.poll(() => page.evaluate(() => window.__printCalls)).toBe(before + 1);
}

test("approve & print needs every category, then prints and marks items Checked-In", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, {
    firstName: "E2E Print",
    items: [{ name: "E2E Lamp", description: "Flickers" }, { name: "E2E Radio", description: "No sound" }],
  });
  await openVisitor(page, asVolunteer, event.id, "E2E Print Tester");

  const approve = page.getByRole("button", { name: "Approve & Print All Tickets" });
  await expect(approve).toBeDisabled();
  await expect(page.getByText("Assign a category to each item before printing")).toBeVisible();

  await page.getByLabel("Category").first().selectOption("Basic Appliances / Lamp");
  await expect.poll(async () => (await getWorkOrder(v.orders[0].id)).category).toBe("Basic Appliances / Lamp");
  await expect(approve).toBeDisabled();
  await page.getByLabel("Category").nth(1).selectOption("Electronics");
  await expect(approve).toBeEnabled();
  await approve.click();

  await expect(page.getByText("Preview of 2 tickets that will be printed and pinned to the board.")).toBeVisible();
  await expect(page.getByText("E2E Print T.").first()).toBeVisible();
  await expect(page.getByText("E2E Print Tester")).toHaveCount(0);
  await expect(page.locator(".print-ticket")).toHaveCount(2);
  await expect(page.locator(".print-ticket svg")).toHaveCount(2); // one QR per ticket
  // The short upper-case /T/ link makes a 29×29 code; a link carrying the full
  // UUID made 37×37 at this origin. qrcode.react draws one viewBox unit per
  // module, with no margin.
  await expect(page.locator(".print-ticket svg").first()).toHaveAttribute("viewBox", "0 0 29 29");

  // Opening the preview isn't printing: the items stay Submitted until Print.
  for (const o of v.orders) {
    expect(await getWorkOrder(o.id)).toMatchObject({ status: "pending", printed_at: null });
  }

  await pressPrint(page);

  for (const o of v.orders) {
    const row = await getWorkOrder(o.id);
    expect(row.status).toBe("pending_assignment");
    expect(row.printed_at).not.toBeNull();
  }

  await page.getByRole("button", { name: "← Client" }).click();
  await expect(page.getByRole("button", { name: /Reprint All Tickets/ })).toBeVisible();
  // Printing moved the items to Checked-In, which is what offers the outcome
  // action. The panel itself is collapsed behind this button.
  await expect(
    page.getByRole("button", { name: "Record Outcome" }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "← Queue" }).click();
  await expect(chip(page, "Checked-In")).toHaveText("Checked-In (2)");
  await expect(page.getByText("(1 waiting)")).toBeVisible();
});

test("a volunteer's ticket shows the V marker after the client name, not in the top row", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, { firstName: "E2E Helper" });
  await updateAttendee(v.attendee.id, { is_volunteer: true });
  await markPrinted(v.orders[0].id);
  const other = await checkIn(event.id, { firstName: "E2E Visitor" });
  await markPrinted(other.orders[0].id);

  await openVisitor(page, asVolunteer, event.id, "E2E Helper Tester");
  await page.getByRole("button", { name: /Reprint/ }).click();
  const ticket = page.locator(".print-ticket");
  await expect(ticket).toHaveCount(1);
  const marker = ticket.getByLabel("Volunteer", { exact: true });
  await expect(marker).toHaveCount(1);
  // It follows the name inside the client line.
  await expect(ticket.locator("div", { hasText: "CLIENT:" }).last()).toContainText("E2E Helper T.V");
  if (process.env.E2E_SCREENSHOT) await ticket.screenshot({ path: process.env.E2E_SCREENSHOT });

  await page.getByRole("button", { name: "← Client" }).click();
  await page.getByRole("button", { name: "← Queue" }).click();
  await page.getByText("E2E Visitor Tester").click();
  await page.getByRole("button", { name: /Reprint/ }).click();
  await expect(page.locator(".print-ticket")).toHaveCount(1);
  await expect(page.locator(".print-ticket").getByLabel("Volunteer", { exact: true })).toHaveCount(0);
});

// ── Leaving without printing ──

const notPrinted = (page) => page.getByRole("heading", { name: /^Tickets? not printed$/ });

test("leaving an unprinted item warns; Approve & Print there prints it, and then leaving doesn't warn", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, { firstName: "E2E Forgot" });
  await openVisitor(page, asVolunteer, event.id, "E2E Forgot Tester");
  const back = page.getByRole("button", { name: "← Queue" });

  // No category yet: it can't be printed, so the warning offers to go back
  // and assign one instead.
  await back.click();
  await expect(notPrinted(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve & Print", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Assign a category" }).click();
  await expect(notPrinted(page)).toHaveCount(0);

  await page.getByLabel("Category").selectOption("Electronics");
  await back.click();
  await expect(notPrinted(page)).toBeVisible();
  // Escape stays on the client.
  await page.keyboard.press("Escape");
  await expect(notPrinted(page)).toHaveCount(0);
  await expect(back).toBeVisible();

  await back.click();
  await page.getByRole("button", { name: "Approve & Print", exact: true }).click();
  await expect(page.locator(".print-ticket")).toHaveCount(1);
  await pressPrint(page);
  expect(await getWorkOrder(v.orders[0].id)).toMatchObject({
    status: "pending_assignment", category: "Electronics",
  });

  await page.getByRole("button", { name: "← Client" }).click();
  await back.click();
  await expect(chip(page, "Checked-In")).toHaveText("Checked-In (1)");
  await expect(notPrinted(page)).toHaveCount(0);
});

test("an item added after printing warns again, and Back to Queue without printing leaves it Submitted", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, {
    firstName: "E2E Partly",
    items: [{ name: "E2E Lamp", description: "x" }, { name: "E2E Fan", description: "y" }],
  });
  await markPrinted(v.orders[0].id);
  await openVisitor(page, asVolunteer, event.id, "E2E Partly Tester");
  await page.getByRole("button", { name: "← Queue" }).click();
  await expect(page.getByText(/^1 item hasn't been approved and printed/)).toBeVisible();
  await page.getByRole("button", { name: "Back to Queue without printing" }).click();
  await expect(chip(page, "Submitted")).toHaveText("Submitted (1)");
  expect((await getWorkOrder(v.orders[1].id)).status).toBe("pending");
});

test("the tab bar and Logout warn about an unprinted item too", async ({ page, event, asVolunteer }) => {
  await checkIn(event.id, { firstName: "E2E Tabs" });
  await openVisitor(page, asVolunteer, event.id, "E2E Tabs Tester");

  await page.getByRole("button", { name: "Queue", exact: true }).click();
  await page.getByRole("button", { name: "Back to Queue without printing" }).click();
  await openFromQueue(page, "E2E Tabs Tester");

  await page.getByRole("button", { name: "Metrics", exact: true }).click();
  await expect(notPrinted(page)).toBeVisible();
  await page.getByRole("button", { name: "Go to Metrics without printing" }).click();
  await expect(page.getByRole("heading", { name: "Metrics" })).toBeVisible();

  // Off the client screen nothing warns.
  await page.getByRole("button", { name: "Queue", exact: true }).click();
  await openFromQueue(page, "E2E Tabs Tester");
  await page.getByRole("button", { name: /Logout/ }).click();
  await expect(notPrinted(page)).toBeVisible();
  await page.getByRole("button", { name: "Log out without printing" }).click();
  await expect(page.getByLabel("Volunteer password")).toBeVisible();
});

// Issue #47: opening the preview used to mark the item Checked-In.
async function openPreview(page, asVolunteer, event, firstName) {
  const v = await checkIn(event.id, { firstName });
  await openVisitor(page, asVolunteer, event.id, `${firstName} Tester`);
  await page.getByLabel("Category").selectOption("Electronics");
  await page.getByRole("button", { name: "Approve & Print Ticket" }).click();
  await expect(page.locator(".print-ticket")).toHaveCount(1);
  return v.orders[0].id;
}

test("leaving the print preview without pressing Print warns and leaves the item Submitted", async ({ page, event, asVolunteer }) => {
  const id = await openPreview(page, asVolunteer, event, "E2E Preview");

  // ← Client doesn't warn; the client screen does when it is left.
  await page.getByRole("button", { name: "← Client" }).click();
  await page.getByRole("button", { name: "← Queue" }).click();
  await expect(notPrinted(page)).toBeVisible();
  await page.getByRole("button", { name: "Approve & Print", exact: true }).click();
  await expect(page.locator(".print-ticket")).toHaveCount(1);

  const done = page.getByRole("button", { name: "Back to Queue", exact: true });
  await done.click();
  await expect(notPrinted(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(notPrinted(page)).toHaveCount(0);
  await expect(page.locator(".print-ticket")).toHaveCount(1);

  await done.click();
  await page.getByRole("button", { name: "Back to Queue without printing" }).click();
  await expect(chip(page, "Submitted")).toHaveText("Submitted (1)");
  expect(await getWorkOrder(id)).toMatchObject({ status: "pending", printed_at: null });
  expect(await page.evaluate(() => window.__printCalls)).toBe(0);
});

test("Print in the preview's warning prints, and then leaving doesn't warn", async ({ page, event, asVolunteer }) => {
  const id = await openPreview(page, asVolunteer, event, "E2E Remind");
  const done = page.getByRole("button", { name: "Back to Queue", exact: true });
  await done.click();
  await page.getByRole("button", { name: "Print", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__printCalls)).toBe(1);
  expect((await getWorkOrder(id)).status).toBe("pending_assignment");
  await done.click();
  await expect(chip(page, "Checked-In")).toHaveText("Checked-In (1)");
});

test("if marking the item Checked-In fails, nothing prints and Print can be pressed again", async ({ page, event, asVolunteer }) => {
  const id = await openPreview(page, asVolunteer, event, "E2E Offline");
  await page.route("**/rest/v1/work_orders*", (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.continue(),
  );
  await page.getByRole("button", { name: "🖨️ Print" }).click();
  await expect(page.getByRole("alert")).toContainText("nothing was printed");
  expect(await page.evaluate(() => window.__printCalls)).toBe(0);
  expect((await getWorkOrder(id)).status).toBe("pending");

  await page.unroute("**/rest/v1/work_orders*");
  await pressPrint(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect((await getWorkOrder(id)).status).toBe("pending_assignment");
});

// Ctrl+P and the browser's print menu skip the Print button. page.pdf() prints
// the same way, so the browser sends its real beforeprint event.
const browserPrint = (page) => page.pdf();

// Counts the page's writes to work_orders from here on.
function countItemWrites(page) {
  const writes = { count: 0 };
  page.on("request", (r) => {
    if (r.method() === "PATCH" && r.url().includes("/rest/v1/work_orders")) writes.count += 1;
  });
  return writes;
}

test("printing the preview with the browser's own print marks the item Checked-In, once", async ({ page, event, asVolunteer }) => {
  const id = await openPreview(page, asVolunteer, event, "E2E CtrlP");
  const writes = countItemWrites(page);
  await browserPrint(page);
  await expect.poll(async () => (await getWorkOrder(id)).status).toBe("pending_assignment");
  const { printed_at } = await getWorkOrder(id);
  expect(printed_at).not.toBeNull();

  // Printing again, either way, saves nothing more.
  await pressPrint(page);
  await browserPrint(page);
  expect(writes.count).toBe(1);
  expect((await getWorkOrder(id)).printed_at).toBe(printed_at);

  await page.getByRole("button", { name: "Back to Queue", exact: true }).click();
  await expect(chip(page, "Checked-In")).toHaveText("Checked-In (1)");
});

test("if the browser's own print can't mark the item Checked-In, the preview says so", async ({ page, event, asVolunteer }) => {
  const id = await openPreview(page, asVolunteer, event, "E2E CtrlPFail");
  await page.route("**/rest/v1/work_orders*", (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.continue(),
  );
  await browserPrint(page);
  await expect(page.getByRole("alert")).toContainText("fixers can't claim it yet");
  expect((await getWorkOrder(id)).status).toBe("pending");

  await page.unroute("**/rest/v1/work_orders*");
  await pressPrint(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect((await getWorkOrder(id)).status).toBe("pending_assignment");
});

test("the browser's own print while Print is still saving doesn't open a second dialog", async ({ page, event, asVolunteer }) => {
  const id = await openPreview(page, asVolunteer, event, "E2E Impatient");
  const writes = countItemWrites(page);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route("**/rest/v1/work_orders*", async (route) => {
    if (route.request().method() === "PATCH") await held;
    await route.continue();
  });
  const print = page.getByRole("button", { name: "🖨️ Print" });
  await print.click();
  await expect(print).toBeDisabled();
  await browserPrint(page);
  release();
  await expect(print).toBeEnabled();
  await page.waitForTimeout(200); // longer than the delay before the dialog
  expect(await page.evaluate(() => window.__printCalls)).toBe(0);
  expect(writes.count).toBe(1);
  expect((await getWorkOrder(id)).status).toBe("pending_assignment");
});

test("if marking the item Checked-In gets no reply, Print gives up and can be pressed again", async ({ page, event, asVolunteer }) => {
  const id = await openPreview(page, asVolunteer, event, "E2E Stalled");
  await page.route("**/rest/v1/work_orders*", (route) =>
    route.request().method() === "PATCH" ? undefined : route.continue(),
  );
  const print = page.getByRole("button", { name: "🖨️ Print" });
  await print.click();
  await expect(print).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText("nothing was printed", { timeout: 15_000 });
  for (const name of ["🖨️ Print", "← Client", "Back to Queue"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeEnabled();
  }
  expect(await page.evaluate(() => window.__printCalls)).toBe(0);
  expect((await getWorkOrder(id)).status).toBe("pending");

  await page.unroute("**/rest/v1/work_orders*");
  await pressPrint(page);
  expect((await getWorkOrder(id)).status).toBe("pending_assignment");
});

test("an item canceled elsewhere while its preview is open stays canceled", async ({ page, event, asVolunteer }) => {
  const id = await openPreview(page, asVolunteer, event, "E2E Raced");
  await updateWorkOrder(id, { status: "canceled", cancel_reason: "client_left" });
  await pressPrint(page);
  expect(await getWorkOrder(id)).toMatchObject({ status: "canceled", printed_at: null });
});

// ── Items added at the desk ──

const addExtraButton = (page) => page.getByRole("button", { name: "Add one more item", exact: true });

// Fills the Add Item form, whose fields come after every item card's.
async function addExtra(page, name, category, issue) {
  await addExtraButton(page).click();
  const add = page.getByRole("button", { name: "Save item" });
  await expect(add).toBeDisabled();
  // The form takes the cursor, so the desk can start typing straight away.
  await expect(page.getByLabel("Item Name").last()).toBeFocused();
  await page.getByLabel("Item Name").last().fill(name);
  await page.getByLabel("Category").last().selectOption(category);
  await expect(add).toBeDisabled();
  await page.getByLabel("Issue").last().fill(issue);
  await add.click();
  await expect(page.getByRole("heading", { name: "Add Item", exact: true })).toHaveCount(0);
}

test("at the limit, the desk adds items over it and they print with the others", async ({ page, asVolunteer }) => {
  const event = await createEvent({ max_items: 2 });
  const v = await checkIn(event.id, {
    firstName: "E2E Extra",
    items: [{ name: "E2E Lamp", description: "Flickers" }, { name: "E2E Radio", description: "No sound" }],
  });
  await openVisitor(page, asVolunteer, event.id, "E2E Extra Tester");

  // Never mind closes the form without writing anything.
  await addExtraButton(page).click();
  await expect(page.getByRole("heading", { name: "Add Item", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Never mind" }).click();
  await expect(page.getByRole("heading", { name: "Add Item", exact: true })).toHaveCount(0);
  expect(await checkInRows(event.id, v.baseCode)).toHaveLength(2);

  await addExtra(page, "E2E Toaster", "Electronics", "No heat");
  await expect(page.getByText(`${v.baseCode}-3`)).toBeVisible();
  await expect(page.getByLabel("Category")).toHaveCount(3);
  await expect(page.getByLabel("Category").last()).toHaveValue("Electronics");

  // There is no cap: the button stays, and a second extra follows the first.
  await addExtra(page, "E2E Bike", "Bikes", "Flat tire");
  await expect(page.getByText(`${v.baseCode}-4`)).toBeVisible();
  await expect(addExtraButton(page)).toBeVisible();

  await page.getByLabel("Category").first().selectOption("Basic Appliances / Lamp");
  await page.getByLabel("Category").nth(1).selectOption("Electronics");
  await page.getByRole("button", { name: "Approve & Print All Tickets" }).click();
  await expect(page.locator(".print-ticket")).toHaveCount(4);
  await pressPrint(page);

  const rows = await checkInRows(event.id, v.baseCode);
  expect(rows.map((r) => [r.code, r.priority, r.status])).toEqual([
    [`${v.baseCode}-1`, 1, "pending_assignment"],
    [`${v.baseCode}-2`, 2, "pending_assignment"],
    [`${v.baseCode}-3`, 3, "pending_assignment"],
    [`${v.baseCode}-4`, 4, "pending_assignment"],
  ]);
  expect(rows[2]).toMatchObject({ item_name: "E2E Toaster", category: "Electronics", description: "No heat" });
  expect(rows[3]).toMatchObject({ item_name: "E2E Bike", category: "Bikes", description: "Flat tire" });
});

test("below the limit, even with one item, the desk can add another", async ({ page, asVolunteer }) => {
  const event = await createEvent({ max_items: 2 });
  const one = await checkIn(event.id, { firstName: "E2E Below" });
  // Two checked in, one canceled.
  const canceled = await checkIn(event.id, {
    firstName: "E2E Canceled",
    items: [{ name: "E2E Lamp", description: "x" }, { name: "E2E Fan", description: "y" }],
  });
  await updateWorkOrder(canceled.orders[1].id, { status: "canceled", cancel_reason: "client_left" });

  await asVolunteer(`/admin?event=${event.id}`);
  await page.getByText("E2E Below Tester").click();
  await addExtra(page, "E2E Toaster", "Electronics", "No heat");
  await expect(page.getByText(`${one.baseCode}-2`)).toBeVisible();
  await expect(addExtraButton(page)).toBeVisible();
  await page.getByRole("button", { name: "← Queue" }).click();
  await page.getByRole("button", { name: "Back to Queue without printing" }).click();

  await page.getByText("E2E Canceled Tester").click();
  await expect(addExtraButton(page)).toBeVisible();

  const rows = await checkInRows(event.id, one.baseCode);
  expect(rows.map((r) => [r.code, r.item_name, r.status])).toEqual([
    [`${one.baseCode}-1`, "E2E Lamp", "pending"],
    [`${one.baseCode}-2`, "E2E Toaster", "pending"],
  ]);
});

test("after printing, an extra item can still be added and prints on its own", async ({ page, asVolunteer }) => {
  const event = await createEvent({ max_items: 2 });
  const v = await checkIn(event.id, {
    firstName: "E2E Late",
    items: [{ name: "E2E Lamp", description: "Flickers" }, { name: "E2E Radio", description: "No sound" }],
  });
  await openVisitor(page, asVolunteer, event.id, "E2E Late Tester");
  await page.getByLabel("Category").first().selectOption("Basic Appliances / Lamp");
  await page.getByLabel("Category").nth(1).selectOption("Electronics");
  await page.getByRole("button", { name: "Approve & Print All Tickets" }).click();
  await expect(page.locator(".print-ticket")).toHaveCount(2);
  await pressPrint(page);

  // Back from the print preview to the client: the option is still there.
  await page.getByRole("button", { name: "← Client" }).click();
  await expect(addExtraButton(page)).toBeVisible();
  await addExtra(page, "E2E Toaster", "Electronics", "No heat");
  await expect(page.getByText(`${v.baseCode}-3`)).toBeVisible();
  await expect(addExtraButton(page)).toBeVisible();

  // Only the new item's ticket prints; the first two are already on the board.
  await page.getByRole("button", { name: "Approve & Print Ticket" }).click();
  await expect(page.locator(".print-ticket")).toHaveCount(1);
  await expect(page.locator(".print-ticket").getByText("E2E Toaster")).toBeVisible();
  await pressPrint(page);

  // Reprint still gives every Checked-In ticket.
  await page.getByRole("button", { name: "← Client" }).click();
  await page.getByRole("button", { name: /Reprint All Tickets/ }).click();
  await expect(page.locator(".print-ticket")).toHaveCount(3);

  const rows = await checkInRows(event.id, v.baseCode);
  expect(rows.map((r) => r.status)).toEqual(["pending_assignment", "pending_assignment", "pending_assignment"]);
});

test("reprint shows the printed items' tickets again", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, { firstName: "E2E Reprint" });
  await markPrinted(v.orders[0].id);
  await openVisitor(page, asVolunteer, event.id, "E2E Reprint Tester");
  await page.getByRole("button", { name: /Reprint Ticket/ }).click();
  await expect(page.locator(".print-ticket")).toHaveCount(1);
  await expect(page.getByText("E2E Reprint T.").first()).toBeVisible();
});

// An item card is found by its item code, which only its own card shows.
const itemCard = (page, code) =>
  page
    .locator("div")
    .filter({ has: page.getByText(code, { exact: true }) })
    .filter({ has: page.getByRole("button", { name: "Cancel item" }) })
    .last();

test("a card's Reprint Ticket prints only that item, with an edit just typed", async ({ page, asVolunteer }) => {
  const event = await createEvent({ max_items: 2 });
  const v = await checkIn(event.id, {
    firstName: "E2E Single",
    items: [{ name: "E2E Lamp", description: "Flickers" }, { name: "E2E Radio", description: "No sound" }],
  });
  for (const o of v.orders) await markPrinted(o.id);
  await openVisitor(page, asVolunteer, event.id, "E2E Single Tester");

  const card = itemCard(page, `${v.baseCode}-2`);
  await card.getByLabel("Item Name").fill("E2E Clock Radio");
  await card.getByRole("button", { name: "Reprint Ticket" }).click();

  const ticket = page.locator(".print-ticket");
  await expect(ticket).toHaveCount(1);
  await expect(ticket).toContainText("E2E Clock Radio");
  await expect(page.getByText("pinned to the board")).toBeVisible();
});

test("a With Fixer ticket reprints from its card, but not with Reprint All Tickets", async ({ page, asVolunteer }) => {
  const event = await createEvent({ max_items: 3 });
  const v = await checkIn(event.id, {
    firstName: "E2E Fixer",
    items: [
      { name: "E2E Lamp", description: "Flickers" },
      { name: "E2E Radio", description: "No sound" },
      { name: "E2E Toaster", description: "No heat" },
    ],
  });
  for (const o of v.orders) await markPrinted(o.id);
  const taken = v.orders.find((o) => o.code === `${v.baseCode}-3`);
  await updateWorkOrder(taken.id, { status: "assigned", fixer_name: "E2E Evan" });
  await openVisitor(page, asVolunteer, event.id, "E2E Fixer Tester");

  await itemCard(page, `${v.baseCode}-3`).getByRole("button", { name: "Reprint Ticket" }).click();
  const ticket = page.locator(".print-ticket");
  await expect(ticket).toHaveCount(1);
  await expect(ticket).toContainText("E2E Toaster");
  // It goes back to the fixer, so the preview doesn't mention the board.
  await expect(page.getByText("pinned to the board")).toHaveCount(0);
  // Reprinting doesn't take the item away from its fixer.
  expect(await getWorkOrder(taken.id)).toMatchObject({ status: "assigned", fixer_name: "E2E Evan" });

  await page.getByRole("button", { name: "← Client" }).click();
  await page.getByRole("button", { name: "🖨️ Reprint All Tickets" }).click();
  await expect(ticket).toHaveCount(2);
  await expect(ticket.getByText("E2E Toaster")).toHaveCount(0);
});

test("item cards show the same five actions in the same order, disabling what doesn't apply", async ({ page, asVolunteer }) => {
  const event = await createEvent({ max_items: 3 });
  const v = await checkIn(event.id, {
    firstName: "E2E Row",
    items: [1, 2, 3].map((n) => ({ name: `E2E Item ${n}`, description: "Broken" })),
  });
  const byCode = (n) => v.orders.find((o) => o.code === `${v.baseCode}-${n}`);
  await markPrinted(byCode(2).id);
  await markPrinted(byCode(3).id);
  await updateWorkOrder(byCode(3).id, { status: "assigned", fixer_name: "E2E Evan" });
  await openVisitor(page, asVolunteer, event.id, "E2E Row Tester");

  const actions = ["Assign to Fixer", "Add Back to Board", "Record Outcome", "Reprint Ticket", "Cancel item"];
  const enabled = {
    1: ["Cancel item"], // Submitted
    2: ["Assign to Fixer", "Record Outcome", "Reprint Ticket", "Cancel item"], // Checked-In
    3: ["Add Back to Board", "Record Outcome", "Reprint Ticket", "Cancel item"], // With Fixer
  };
  for (const n of [1, 2, 3]) {
    const buttons = itemCard(page, `${v.baseCode}-${n}`).getByRole("button");
    await expect(buttons).toHaveText(actions);
    for (const [i, name] of actions.entries()) {
      await expect(buttons.nth(i), `item ${n}: ${name}`).toBeEnabled({ enabled: enabled[n].includes(name) });
    }
  }
});

test("printed tickets can be reprinted while a new item is still Submitted", async ({ page, asVolunteer }) => {
  const event = await createEvent({ max_items: 3 });
  const v = await checkIn(event.id, {
    firstName: "E2E Mixed",
    items: [
      { name: "E2E Lamp", description: "Flickers" },
      { name: "E2E Radio", description: "No sound" },
      { name: "E2E Toaster", description: "No heat" },
    ],
  });
  const byCode = (n) => v.orders.find((o) => o.code === `${v.baseCode}-${n}`);
  await markPrinted(byCode(1).id);
  await openVisitor(page, asVolunteer, event.id, "E2E Mixed Tester");

  // Only the printed item offers a reprint, and one ticket needs no "All".
  await expect(page.getByRole("button", { name: /Reprint/, disabled: false })).toHaveCount(1);
  await expect(itemCard(page, `${v.baseCode}-1`).getByRole("button", { name: "Reprint Ticket" })).toBeEnabled();

  await markPrinted(byCode(2).id);
  await page.reload();
  await page.getByText("E2E Mixed Tester").click();
  await page.getByRole("button", { name: "🖨️ Reprint All Tickets" }).click();
  // The Submitted item was never approved, so it isn't printed.
  await expect(page.locator(".print-ticket")).toHaveCount(2);
  await expect(page.locator(".print-ticket").getByText("E2E Toaster")).toHaveCount(0);
  expect((await getWorkOrder(byCode(3).id)).status).toBe("pending");
});

test("Back to Queue on the print preview goes straight to the queue", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, { firstName: "E2E Done" });
  await markPrinted(v.orders[0].id);
  await openVisitor(page, asVolunteer, event.id, "E2E Done Tester");
  await page.getByRole("button", { name: /Reprint Ticket/ }).click();
  await expect(page.locator(".print-ticket")).toHaveCount(1);

  await page.getByRole("button", { name: /Print/ }).click();
  await expect.poll(() => page.evaluate(() => window.__printCalls)).toBe(1);

  await page.getByRole("button", { name: "Back to Queue" }).click();
  // Lands on the queue for the same event, not on the visitor detail.
  await expect(page.locator(".print-ticket")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Reprint Ticket/ })).toHaveCount(0);
  await expect(chip(page, "Checked-In")).toHaveText("Checked-In (1)");
});
