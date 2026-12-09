// The Events tab's "Send to Mailchimp" and the send-to-mailchimp Edge Function.
//
// Mailchimp itself is never called: the local stack has no MAILCHIMP_API_KEY /
// MAILCHIMP_AUDIENCE_ID secrets, so a real send stops at "not_configured".
// These tests pin who may call the function, the tag it would use, and the
// stops it makes before reaching Mailchimp. A real send against a test
// audience is in docs/manual-test-playbook.md.

import { test, expect } from "./support/fixtures.js";
import { createEvent, createStrayUser, invokeFunctionAs, tag } from "./support/stack.js";

const eventCard = (page, name) =>
  page.locator("div").filter({ has: page.getByText(name, { exact: true }) }).filter({ has: page.getByRole("button", { name: "Configure Event" }) }).last();

test("the modal shows the tag, and says when Mailchimp isn't set up", async ({ page, asAdmin }) => {
  const event = await createEvent({ name: `E2E Mailchimp #${tag()} (test)`, date: "2026-12-06" });
  await asAdmin("/admin?tab=events");
  await eventCard(page, event.name).getByRole("button", { name: "Send to Mailchimp" }).click();

  await expect(page.getByRole("heading", { name: `Send to Mailchimp — ${event.name}` })).toBeVisible();
  const expectedTag = `20261206_${event.name.replace(/[^A-Za-z0-9 ]/g, "").trim().replace(/ +/g, "_")}_Client`;
  await expect(page.getByText(expectedTag, { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(/Mailchimp isn't set up yet/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Send to Mailchimp/ })).toHaveCount(0);
});

test("an event that doesn't collect email has no one to send", async ({ page, asAdmin }) => {
  const event = await createEvent({ collect_email: false });
  await asAdmin("/admin?tab=events");
  await eventCard(page, event.name).getByRole("button", { name: "Send to Mailchimp" }).click();
  await expect(page.getByText("This event doesn't collect email addresses, so there's no one to send.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
});

test("only an admin can call send-to-mailchimp", async ({ event, admin }) => {
  const volunteer = await invokeFunctionAs("volunteer", "send-to-mailchimp", { event_id: event.id });
  expect(volunteer.status).toBe(403);

  const stray = await invokeFunctionAs(await createStrayUser(), "send-to-mailchimp", { event_id: event.id });
  expect(stray.status).toBe(403);

  const asAdmin = await invokeFunctionAs(admin, "send-to-mailchimp", { event_id: event.id });
  expect(asAdmin.status).toBe(200);
  expect(asAdmin.body).toMatchObject({ ok: false, reason: "not_configured" });
});

test("the function stops at collect_email off, before Mailchimp", async ({ admin }) => {
  const event = await createEvent({ collect_email: false });
  const res = await invokeFunctionAs(admin, "send-to-mailchimp", { event_id: event.id });
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ ok: false, reason: "email_off" });
});
