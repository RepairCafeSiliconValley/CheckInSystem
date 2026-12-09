// Unit tests for src/lib/mailchimpTag.js, the tag a client gets in Mailchimp.
//
//   npm run test:unit

import { test } from "node:test";
import assert from "node:assert/strict";
import { MAILCHIMP_TAG_MAX, mailchimpClientTag } from "../../src/lib/mailchimpTag.js";

test("the tag is YYYYMMDD plus the event name's first two words plus _Client", () => {
  assert.equal(mailchimpClientTag("2026-12-06", "Tzu Chi Buddhist Foundation"), "20261206_Tzu_Chi_Client");
  assert.equal(mailchimpClientTag("2026-10-18", "Billy DeFrank LGBTQ+ Community Center"), "20261018_Billy_DeFrank_Client");
  assert.equal(mailchimpClientTag("2026-11-08", "Palo Alto"), "20261108_Palo_Alto_Client");
  assert.equal(mailchimpClientTag("2026-10-03", "Fall Garden Fair"), "20261003_Fall_Garden_Client");
  assert.equal(mailchimpClientTag("2026-03-29", "Hacker Dojo"), "20260329_Hacker_Dojo_Client");
});

test("a one-word name is used whole", () => {
  assert.equal(mailchimpClientTag("2026-12-06", "Milpitas"), "20261206_Milpitas_Client");
});

test("special characters are removed before the words are counted", () => {
  assert.equal(mailchimpClientTag("2026-12-06", "Tzu Chi #2 (Dec.)"), "20261206_Tzu_Chi_Client");
  assert.equal(mailchimpClientTag("2026-12-06", "@ Sunnyvale Library"), "20261206_Sunnyvale_Library_Client");
  assert.equal(mailchimpClientTag("2026-12-06", "Café @ Sunnyvale"), "20261206_Caf_Sunnyvale_Client");
  assert.equal(mailchimpClientTag("2026-12-06", "  Palo   Alto  Library"), "20261206_Palo_Alto_Client");
});

test("case is kept", () => {
  assert.equal(mailchimpClientTag("2026-01-31", "San Jose RC"), "20260131_San_Jose_Client");
});

test("a very long word is trimmed so the tag fits Mailchimp's limit, keeping the suffix", () => {
  const tag = mailchimpClientTag("2026-12-06", "A".repeat(200));
  assert.equal(tag.length, MAILCHIMP_TAG_MAX);
  assert.ok(tag.startsWith("20261206_A"));
  assert.ok(tag.endsWith("_Client"));
  // A cut that lands on the underscore doesn't leave "__Client".
  assert.equal(mailchimpClientTag("2026-12-06", `${"A".repeat(83)} B`), `20261206_${"A".repeat(83)}_Client`);
});
