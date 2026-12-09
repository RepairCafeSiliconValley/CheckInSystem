// The Mailchimp tag a client is given for the event they attended:
// YYYYMMDD_eventName_client, with every character of the event name that
// isn't an ASCII letter or digit removed ("Milpitas Library #2" on 2026-12-06
// becomes 20261206_MilpitasLibrary2_client).
//
// DUPLICATED IN supabase/functions/send-to-mailchimp/index.ts — that file runs
// on Deno and can't import from src/. Keep the two in step: the Edge Function's
// copy is what actually tags people; this one shows the tag on the Events tab
// before sending.

// Mailchimp rejects tag names longer than 100 characters.
export const MAILCHIMP_TAG_MAX = 100;

const SUFFIX = "_client";

export function mailchimpClientTag(eventDate, eventName) {
  const date = String(eventDate ?? "").slice(0, 10).replace(/-/g, "");
  const name = String(eventName ?? "").replace(/[^A-Za-z0-9]/g, "");
  // Trim the name, never the date or suffix, so a long name still makes a
  // tag in the agreed shape.
  const room = MAILCHIMP_TAG_MAX - date.length - 1 - SUFFIX.length;
  return `${date}_${name.slice(0, room)}${SUFFIX}`;
}
