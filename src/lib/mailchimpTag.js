// The Mailchimp tag a client is given for the event they attended:
// YYYYMMDD_First_Second_Client, from the first two words of the event name.
// Every character that isn't an ASCII letter, digit or space is removed first,
// then the first two words are joined with an underscore ("Tzu Chi Buddhist
// Foundation" on 2026-12-06 becomes 20261206_Tzu_Chi_Client; "Billy DeFrank
// LGBTQ+ Community Center" becomes Billy_DeFrank). A one-word name is used
// whole.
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
    .split(/\s+/)
    .slice(0, 2)
    .join("_");
  // Trim the name, never the date or suffix, so a long name still makes a
  // tag in the agreed shape; don't leave it ending in an underscore.
  const room = MAILCHIMP_TAG_MAX - date.length - 1 - SUFFIX.length;
  return `${date}_${name.slice(0, room).replace(/_+$/, "")}${SUFFIX}`;
}

// The admin can edit the tag in the Send to Mailchimp popup before sending.
// An edited tag must be non-empty, at most MAILCHIMP_TAG_MAX characters, and
// only ASCII letters, digits and underscores: no spaces or other characters.
// Returns what's wrong, for the popup to show, or null when the tag is fine.
//
// DUPLICATED IN supabase/functions/send-to-mailchimp/index.ts, which rejects a
// bad tag too, so the rule holds whatever calls the function.
export function mailchimpTagProblem(tag) {
  if (tag == null || tag === "") return "Enter a tag.";
  if (!/^[A-Za-z0-9_]+$/.test(tag)) {
    return "Use only letters, numbers and underscores (_): no spaces or other characters.";
  }
  if (tag.length > MAILCHIMP_TAG_MAX) {
    return `Keep the tag to ${MAILCHIMP_TAG_MAX} characters or fewer.`;
  }
  return null;
}
