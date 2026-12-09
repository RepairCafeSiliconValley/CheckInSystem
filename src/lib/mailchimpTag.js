// The Mailchimp tag a client is given for the event they attended:
// YYYYMMDD_Event_Name_Client. In the event name, every character that isn't
// an ASCII letter, digit or space is removed, then each run of spaces becomes
// one underscore ("Palo Alto" on 2026-11-08 becomes 20261108_Palo_Alto_Client;
// "Tzu Chi #2 (Dec.)" becomes Tzu_Chi_2_Dec).
//
// DUPLICATED IN supabase/functions/send-to-mailchimp/index.ts — that file runs
// on Deno and can't import from src/. Keep the two in step: the Edge Function's
// copy is what actually tags people; this one shows the tag on the Events tab
// before sending.

// Mailchimp rejects tag names longer than 100 characters.
export const MAILCHIMP_TAG_MAX = 100;

const SUFFIX = "_Client";

export function mailchimpClientTag(eventDate, eventName) {
  const date = String(eventDate ?? "").slice(0, 10).replace(/-/g, "");
  const name = String(eventName ?? "")
    .replace(/[^A-Za-z0-9\s]/g, "")
    .trim()
    .replace(/\s+/g, "_");
  // Trim the name, never the date or suffix, so a long name still makes a
  // tag in the agreed shape; don't leave it ending in an underscore.
  const room = MAILCHIMP_TAG_MAX - date.length - 1 - SUFFIX.length;
  return `${date}_${name.slice(0, room).replace(/_+$/, "")}${SUFFIX}`;
}
