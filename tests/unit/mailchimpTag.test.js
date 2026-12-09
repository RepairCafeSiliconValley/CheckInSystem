// Unit tests for src/lib/mailchimpTag.js, the tag a client gets in Mailchimp.
//
//   npm run test:unit

import { test } from "node:test";
import assert from "node:assert/strict";
import { MAILCHIMP_TAG_MAX, mailchimpClientTag } from "../../src/lib/mailchimpTag.js";

test("the tag is YYYYMMDD_eventName_client", () => {
  assert.equal(mailchimpClientTag("2026-12-06", "Milpitas"), "20261206_Milpitas_client");
});

test("spaces and special characters are removed from the event name", () => {
  assert.equal(
    mailchimpClientTag("2026-12-06", "Milpitas Library #2 (Dec.)"),
    "20261206_MilpitasLibrary2Dec_client",
  );
  assert.equal(mailchimpClientTag("2026-12-06", "Café @ Sunnyvale"), "20261206_CafSunnyvale_client");
});

test("case is kept", () => {
  assert.equal(mailchimpClientTag("2026-01-31", "San Jose RC"), "20260131_SanJoseRC_client");
});

test("a long name is trimmed so the tag fits Mailchimp's limit, keeping the suffix", () => {
  const tag = mailchimpClientTag("2026-12-06", "A".repeat(200));
  assert.equal(tag.length, MAILCHIMP_TAG_MAX);
  assert.ok(tag.startsWith("20261206_A"));
  assert.ok(tag.endsWith("_client"));
});
