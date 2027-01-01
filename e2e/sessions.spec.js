// Issue #62: a laptop whose session had ended kept working on screen while its
// saves went nowhere, and printed a ticket with no category.

import { test, expect } from "./support/fixtures.js";
import {
  checkIn,
  createAdmin,
  getAttendee,
  getWorkOrder,
  localVolunteerPassword,
  sessionHashFor,
  updateAppUser,
  volunteerSessionHash,
} from "./support/stack.js";

const gate = (page) => page.getByRole("heading", { name: "Sign In" });
const signedOutMessage = (page) => page.getByText(/You were signed out on this device/);
const approve = (page) => page.getByRole("button", { name: "Approve & Print Ticket" });
const DESK_TABLES = /\/rest\/v1\/(work_orders|attendees)/;

async function openClient(page, name) {
  await page.getByText(`${name} Tester`).click();
  await expect(page.getByLabel("Category")).toBeVisible();
}

// Makes the stored access token look expired, as it is after an hour. The next
// request then makes a real refresh against Supabase Auth.
const expireToken = (page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith("-auth-token"));
    const session = JSON.parse(localStorage.getItem(key));
    session.expires_at = Math.floor(Date.now() / 1000) - 10;
    localStorage.setItem(key, JSON.stringify(session));
  });

// Ends the page's session on the server, as a revoked login would.
const breakRefresh = (page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith("-auth-token"));
    const session = JSON.parse(localStorage.getItem(key));
    session.refresh_token = "revoked";
    localStorage.setItem(key, JSON.stringify(session));
  });

const failWrites = (page) =>
  page.route(DESK_TABLES, (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.continue(),
  );

test("one device logging out leaves another on the same account signed in", async ({ page, browser, baseURL, event, asVolunteer }) => {
  const v = await checkIn(event.id, { firstName: "E2E Laptop" });
  await asVolunteer(`/admin?event=${event.id}`);
  await openClient(page, "E2E Laptop");

  const other = await browser.newContext({ baseURL });
  const otherPage = await other.newPage();
  await otherPage.goto(`/admin${await volunteerSessionHash()}`);
  await otherPage.getByRole("button", { name: /Logout/ }).click();
  await expect(gate(otherPage)).toBeVisible();
  await other.close();

  await expireToken(page);
  await page.getByLabel("Category").selectOption("Electronics");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect((await getWorkOrder(v.orders[0].id)).category).toBe("Electronics");
});

test("a session that ends shows the sign-in gate, and signing in returns to the client", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, { firstName: "E2E Ended" });
  await asVolunteer(`/admin?event=${event.id}`);
  await openClient(page, "E2E Ended");

  await breakRefresh(page);
  await expireToken(page);
  await page.getByLabel("Category").selectOption("Electronics");
  await expect(gate(page)).toBeVisible();
  await expect(signedOutMessage(page)).toBeVisible();

  await page.getByLabel("Volunteer password").fill(localVolunteerPassword());
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByLabel("Category")).toHaveValue("");
  await page.getByLabel("Category").selectOption("Electronics");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect((await getWorkOrder(v.orders[0].id)).category).toBe("Electronics");
});

test("a session that ends on the print preview prints nothing", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, { firstName: "E2E Previewed" });
  await asVolunteer(`/admin?event=${event.id}`);
  await openClient(page, "E2E Previewed");
  await page.getByLabel("Category").selectOption("Electronics");
  await approve(page).click();
  await expect(page.locator(".print-ticket")).toHaveCount(1);

  await breakRefresh(page);
  await expireToken(page);
  await page.getByRole("button", { name: "🖨️ Print" }).click();
  await expect(signedOutMessage(page)).toBeVisible();
  expect(await page.evaluate(() => window.__printCalls)).toBe(0);
  expect((await getWorkOrder(v.orders[0].id)).status).toBe("pending");
});

test("pressing Logout doesn't say the session ended", async ({ page, asVolunteer }) => {
  await asVolunteer("/admin");
  await page.getByRole("button", { name: /Logout/ }).click();
  await expect(gate(page)).toBeVisible();
  await expect(signedOutMessage(page)).toHaveCount(0);
});

test("after a failed save nothing prints, and trying again prints the category", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, { firstName: "E2E Wifi" });
  await asVolunteer(`/admin?event=${event.id}`);
  await openClient(page, "E2E Wifi");

  await failWrites(page);
  await page.getByLabel("Category").selectOption("Electronics");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Couldn't save your changes.");
  await approve(page).click();
  await expect(alert).toContainText("nothing was printed");
  await expect(alert).toBeInViewport();
  await expect(page.locator(".print-ticket")).toHaveCount(0);
  expect(await getWorkOrder(v.orders[0].id)).toMatchObject({ category: "", status: "pending" });

  await page.unroute(DESK_TABLES);
  await approve(page).click();
  await expect(page.locator(".print-ticket")).toContainText(/electronics/i);
});

test("the next save after a failed one saves the earlier edit too", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, { firstName: "E2E Retry" });
  await asVolunteer(`/admin?event=${event.id}`);
  await openClient(page, "E2E Retry");

  await failWrites(page);
  await page.getByLabel("Category").selectOption("Electronics");
  await expect(page.getByRole("alert")).toBeVisible();
  await page.unroute(DESK_TABLES);

  await page.getByLabel("Zip Code").fill("94040");
  await page.getByLabel("Zip Code").blur();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect((await getWorkOrder(v.orders[0].id)).category).toBe("Electronics");
  expect((await getAttendee(v.attendee.id)).zip_code).toBe("94040");
});

test("a failed save on the way back to the queue stays, and offers leaving without saving", async ({ page, event, asVolunteer }) => {
  await checkIn(event.id, { firstName: "E2E Stuck" });
  await asVolunteer(`/admin?event=${event.id}`);
  await openClient(page, "E2E Stuck");
  await failWrites(page);
  await page.getByRole("button", { name: "← Queue" }).click();
  await page.getByRole("button", { name: "Back to Queue without printing" }).click();
  await expect(page.getByRole("alert")).toContainText("Couldn't save your changes.");
  await page.getByRole("button", { name: "Back to Queue without saving" }).click();
  await expect(page.getByPlaceholder(/^Search by name/)).toBeVisible();
});

test("a cancel that fails says so", async ({ page, event, asVolunteer }) => {
  const v = await checkIn(event.id, { firstName: "E2E NoCancel" });
  await asVolunteer(`/admin?event=${event.id}`);
  await openClient(page, "E2E NoCancel");
  await failWrites(page);
  await page.getByRole("button", { name: "Cancel item" }).click();
  await page.getByRole("button", { name: "Disallowed Item" }).click();
  await expect(page.getByRole("alert")).toContainText("Couldn't save your changes.");
  expect((await getWorkOrder(v.orders[0].id)).status).toBe("pending");
});

// The session is still valid here, so only the "no rows changed" check can
// notice: RLS reports success for an update it filtered out.
test("a save the database ignores is reported, not shown as Saved", async ({ page, event }) => {
  const admin = await createAdmin();
  const v = await checkIn(event.id, { firstName: "E2E Ignored" });
  await page.goto(`/admin?event=${event.id}${await sessionHashFor(admin)}`);
  await openClient(page, "E2E Ignored");
  await updateAppUser(admin.id, { disabled: true });

  await page.getByLabel("Category").selectOption("Electronics");
  await expect(page.getByRole("alert")).toContainText("Couldn't save your changes.");
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0);
  expect((await getWorkOrder(v.orders[0].id)).category).toBe("");
});
