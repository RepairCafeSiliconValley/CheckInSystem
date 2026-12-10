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
  // The first two words of "E2E Mailchimp #… (test)".
  const expectedTag = "20261206_E2E_Mailchimp_Client";
  const tagField = page.getByLabel("Mailchimp tag");
  await expect(tagField).toHaveValue(expectedTag);

  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(/Mailchimp isn't set up yet/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Send to Mailchimp/ })).toHaveCount(0);
});

test("the tag can be edited, but not to empty, spaces or special characters", async ({ page, event, asAdmin }) => {
  await asAdmin("/admin?tab=events");
  await eventCard(page, event.name).getByRole("button", { name: "Send to Mailchimp" }).click();
  const tagField = page.getByLabel("Mailchimp tag");
  const send = page.getByRole("button", { name: "Send", exact: true });

  await tagField.fill("");
  await expect(page.getByText("Enter a tag.")).toBeVisible();
  await expect(send).toBeDisabled();

  for (const bad of ["Tzu Chi", "LGBTQ+", "Fall-2026"]) {
    await tagField.fill(bad);
    await expect(page.getByText(/Use only letters, numbers and underscores/)).toBeVisible();
    await expect(send).toBeDisabled();
  }

  await tagField.fill("Fall_2026_Clients");
  await expect(page.getByText(/Use only letters, numbers and underscores/)).toHaveCount(0);
  await expect(send).toBeEnabled();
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

test("the function refuses a bad tag, and uses an edited one", async ({ event, admin }) => {
  for (const tag of ["", null, "Tzu Chi", "LGBTQ+", "A".repeat(101)]) {
    const res = await invokeFunctionAs(admin, "send-to-mailchimp", { event_id: event.id, tag });
    expect(res.status, JSON.stringify(tag)).toBe(400);
  }
  // The check comes after the admin check: a non-admin still gets 403.
  const volunteer = await invokeFunctionAs("volunteer", "send-to-mailchimp", { event_id: event.id, tag: "Tzu Chi" });
  expect(volunteer.status).toBe(403);

  const ok = await invokeFunctionAs(admin, "send-to-mailchimp", { event_id: event.id, tag: "Fall_2026_Clients" });
  expect(ok.status).toBe(200);
  expect(ok.body.tag).toBe("Fall_2026_Clients");
});

test("the function stops at collect_email off, before Mailchimp", async ({ admin }) => {
  const event = await createEvent({ collect_email: false });
  const res = await invokeFunctionAs(admin, "send-to-mailchimp", { event_id: event.id });
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ ok: false, reason: "email_off" });
});
