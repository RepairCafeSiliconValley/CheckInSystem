# Glossary

The words used in the Repair Café Silicon Valley Check-In app: what people see on screen, what
the code and database call it, and how the two line up. Where a term has a different name in the
UI and in the code, both are given as **UI term** (`code_name`).

`src/lib/constants.js` is the source of truth for every list of values (categories, statuses,
outcomes, reasons). If this file and `constants.js` disagree, `constants.js` wins.

---

## People and access levels

The app has exactly three **access levels**. The word "staff" is retired and should not be used
for any of them.

| Term | Meaning |
|---|---|
| **Client** | A member of the public who brings an item to be repaired. Also the access level with no login (the Supabase `anon` role): the landing page, the check-in form and the ticket page. Stored as an **attendee**; called a **visitor** in some code names. |
| **Visitor** | Same person as a client. Used only in code (`CoordinatorVisitorDetail`, `fetchVisitorGroups`). On screen, always say "client". |
| **Attendee** (`attendees` table) | The database row for a client at one event: name, email, phone, ZIP code, opt-ins. One attendee per check-in, so the same person at two events is two attendees. |
| **Volunteer** | The **access level** for people working an event, who sign in with the shared volunteer password and get the Queue and Metrics tabs. Not to be confused with the **volunteer flag** on a client. |
| **Volunteer flag** (`attendees.is_volunteer`) | Marks a client who also happens to be one of our volunteers. The person is still a client, and their items are checked in like anyone else's; there is no separate kind of "volunteer client", so don't use that phrase. Set with the "Client is a volunteer" checkbox on the client detail screen; marked with a black "V" pill on the ticket and a VOL tag in the queue, counted separately in Metrics ("N volunteers"), and exported as the "Volunteer" column. Grants no access. The column is unrelated to the SQL function `is_volunteer()`; never use it for access. |
| **Volunteer account** | The one shared Supabase Auth user, `volunteer@repaircafe.app` (`VOLUNTEER_ACCOUNT_EMAIL`), that the volunteer password signs in as. Recognised in SQL by `is_volunteer()` ("is this session the shared login?"), not to be confused with the column `attendees.is_volunteer`. |
| **Admin** | An organizer with a personal Google login whose email is on the admin allowlist. Gets every tab, including Events and Admins. Recognised in SQL by `is_admin()`. |
| **Fixer** | The volunteer who repairs an item. Fixers use the ticket page on their own phones without logging in; their name is typed as free text (`work_orders.fixer_name`). Queue cards show it on an item that is with a fixer ("Currently with Maria"), completed ("Completed by Maria") or cancelled ("Was with Maria"), and the queue can be searched by it. |
| **Coordinator** | Informal name for a volunteer working the check-in desk: approving items, printing tickets, recording outcomes. A job, not an access level, and **not used on screen**: there, always name the place, "the check-in desk" ("ask at the check-in desk"). Survives in code names (`CoordinatorQueue`, `CoordinatorVisitorDetail`) and comments. |
| **Check-in desk** | Where volunteers confirm a client's items and print their tickets, finishing check-in. The on-screen name for it, used for clients ("bring your item to the check-in desk"), in the default text message, and for fixers on the ticket page. "The front desk" or "the desk" in docs and code comments. |
| **Maintainer / project owner** | The people who review and merge pull requests and do `dev` → `main` releases. |

## Events

| Term | Meaning |
|---|---|
| **Repair Café / Repair Cafe** | The organisation's name, spelled both ways on screen today. "Repair Café" is in the waiver, the newsletter checkbox and the default text message; "Repair Cafe" is in the browser tab title, the logo's alt text and the landing page's event chooser. **Leave existing text as it is**: standardising was considered and judged not worth it for now (and the waiver's wording can't change without bumping `WAIVER_VERSION`). Code names, file names and URLs use plain `RepairCafe` / `repair-cafe`. |
| **Event** (`events`) | One Repair Café session at a date and place. Everything else (attendees, work orders, metrics) hangs off an event. |
| **Open / Closed** (`is_open`) | Whether the event accepts check-ins. New events start closed. "Open Check-In", "Close Check-In" and "Reopen Check-In" toggle it. |
| **First opened** (`first_opened_at`) | Set by a trigger the first time an event is opened; decides whether the button says "Open" or "Reopen". |
| **Check-in QR code / check-in link** | The QR shown at the event entrance, pointing at `/checkin?event=<id>`. Shown and copied from the Events tab. |
| **Max items per client** (`max_items`) | How many items a client can enter on the public check-in form (1–10, default 2). Does not limit items added at the desk. |
| **Collect email / Collect phone / Record item weight** (`collect_email`, `collect_phone`, `collect_weight`) | Per-event switches for which fields the form and the desk show. |
| **Text message template** (`text_message_template`) | The per-event SMS sent when an item goes to a fixer (claimed or assigned). Placeholders: `[item_name]`, `[client_first_name]`, `[fixer_name]`. |
| **Configure Event** | The Events-tab dialog for changing an event's settings after it's created. |

## Check-in

| Term | Meaning |
|---|---|
| **Check-in** | The whole process of a client arriving with their items. It **starts on the client's phone** and **finishes at the desk**. On the phone the client fills in the public form at `/checkin?event=<id>`: name, ZIP, optional email/phone, items, waiver, text opt-in, then presses **Submit**. It is saved atomically by the `checkin_visitor` RPC, and the items are **Submitted**. The client is then told to go to the check-in desk "to finish registering", where the desk approves the items and prints their tickets, and the items are **Checked-In**. |
| **Checked-In** | The status label for `pending_assignment`: the desk has approved the item and printed its ticket, so check-in is complete. "Not Checked In Yet" on the ticket page and the cancel reason "Never Checked In" use the same meaning. |
| **Submitted** | The status label for `pending`: the client has pressed Submit on the form, but the desk hasn't printed the ticket. Also the time printed on the ticket and queue card (`submittedStamp()`), the "Submitted" column of the Export Clients CSV, and the start of "median submitted → done" in Metrics. |
| **Waiver** (`waiver_acceptances`) | The "Authorization & Waiver" the client accepts during check-in. Each acceptance stores `WAIVER_VERSION`, the full text and a SHA-256 hash as an audit trail. Changing `WAIVER_SECTIONS` means bumping `WAIVER_VERSION`. |
| **Newsletter opt-in** (`newsletter_opt_in`) | The client's choice to subscribe to the RCSV newsletter. |
| **Text opt-in** (`text_message_opt_in`) | The client's consent, on the "Get a text when it's your turn" step, to be texted when their item goes to a fixer. |
| **Item limit** | See *Max items per client*. |

## Items, work orders and tickets

| Term | Meaning |
|---|---|
| **Item** | One thing a client brought for repair. Shown to people as an item. |
| **Work order** (`work_orders`) | The database row for an item: name, category, issue, weight, status, outcome, fixer, timestamps. "Item" and "work order" are the same thing. |
| **Item name** (`item_name`) | What the item is ("Coffee machine"). |
| **Issue** (`description`) | What's wrong with it. The check-in form asks "What's wrong with it?"; the desk and ticket call it "Issue". |
| **Category** | The repair table the item goes to: Basic Appliances / Lamp, Bikes, Computer / Phone, Electronics, Furniture / Wood, Jewelry, Mechanical, Sewing / Textiles, Special Skills, Other. Items without one count as **Uncategorized** in Metrics, and must get one before printing. |
| **Weight** (`weight_kg`) | Item weight in kilograms, entered at the desk when the event records weight. Blank means "not weighed", which is different from 0. Must be between 0 and 9999.99. |
| **Client ID** (`baseCode`) | The three-character ID (letter-digit-letter, e.g. `A3K`) given to each client at check-in, unique within an event. Shown to the client as "Your ID" on the check-in confirmation, printed in the middle of the ticket above the QR, and searchable in the queue ("Search by name, email, phone, ID, item, or fixer…"). In code it's a "code" (`baseCode`, `work_orders.code`); on screen, always "ID". |
| **Item ID** (`work_orders.code`) | The client ID plus the item's number (normally its priority), e.g. `A3K-1`, `A3K-2`. Listed under the client ID on the check-in confirmation, shown on queue cards, the desk card and the ticket page, searchable in the queue, and the "Item ID" column of the work-order CSV. **Not the same as the CSV's other "… ID" columns** ("Event ID", "Work Order ID", "Attendee ID"), which hold long UUIDs: filter on "Item ID", join exports on the UUIDs. |
| **Priority** (`priority`) | The item's number among its client's items (1, 2, 3…), in the order the client listed them; an item added at the desk goes last. The check-in form asks clients to put their most important item first ("Item #1 is your top priority"), but it is **not a rule about order of work**: fixers choose items they're comfortable fixing. Two conventions: a fixer taking several items from one client starts with the lowest number; and a fixer who finds, say, #2 on the board without #1 should look for the client with whoever has #1. Shown as **#1** on the ticket, **Priority 1** at the desk and on the ticket page, **P1** on queue chips, and **Item #1** on the check-in form; #1 is navy and later numbers orange. Normally the same number as the item ID's suffix (`A3K-1`): the item ID is for finding an item, the priority for telling a client's items apart. |
| **Ticket** | The printed thermal slip for one item (72 mm wide): submitted time, `#priority`, category, item, issue, client name, client ID and one QR. |
| **Ticket code** | A developer term: the first 16 hex digits of the work order's UUID. The ticket QR encodes `/T/<CODE>` in upper case so the QR is small and scans reliably; `resolve_ticket_code` turns it back into the id. It is never shown on screen or on paper, so in anything people read, say "the ticket's QR" or "the ticket link". Not the same as the item ID. |
| **QR code** | The square barcode itself. Unrelated to the IDs and ticket code above: the check-in QR holds the event's check-in link, and a ticket's QR holds its ticket link. |
| **Ticket page** (`Ticket.jsx`) | The page a ticket's QR opens: `/T/:code`, or `/fix/:id` and `/claim/:id` for older tickets with the full UUID. It shows the claim form or the outcome form depending on the item's status. Client level; no login. |
| **The board** | The physical board where printed tickets wait for a fixer to take them. "Put this item back on the board" undoes a claim or an assignment. |
| **Approve & Print** | The desk action that opens the print preview for a client's Submitted items. They become Checked-In when **Print** is pressed on the preview (or it is printed with Ctrl+P or the browser's menu), not before. Prints only those items. |
| **Ticket not printed** | The warning shown on leaving the client detail screen (← Queue, a tab, or Logout) while any of the client's items is still Submitted. Offers Approve & Print, or leaving anyway ("Back to Queue without printing"); if an item has no category, "Assign a category" replaces Approve & Print. Also shown on leaving the print preview with "Back to Queue" before pressing Print; there it offers Print. |
| **Reprint Ticket / Reprint All Tickets** | Printing a ticket again. "Reprint Ticket" on an item's card prints that item's ticket, Checked-In or With Fixer. "Reprint All Tickets", shown when the client has two or more Checked-In items, prints every Checked-In ticket. Neither changes the item's status. |
| **Add one more item** | The desk adding an item for a client after check-in (`add_extra_work_order`). Not limited by max items. |
| **Text flag** | The filled speech-bubble glyph beside `#priority` on a ticket, meaning this client will get a text when the item goes to a fixer. |
| **V pill** | The black "V" printed after the client's name when the client has the volunteer flag. |

## Item status (where the item is)

`status` says whether an item has finished; `outcome` says how. The `key` is what's stored; the
label is display-only and can change without a migration.

| Label | Key | Meaning |
|---|---|---|
| **Submitted** | `pending` | Submitted by the client on their phone; ticket not printed yet. |
| **Checked-In** | `pending_assignment` | Approved and printed; on the board waiting for a fixer. Set, with `printed_at`, when Print is pressed on the print preview. |
| **With Fixer** | `assigned` | A fixer has it, whether they claimed it or the desk assigned it. Written only by the `claim-and-notify` Edge Function. `assigned_at` is stamped. |
| **Completed** | `completed` | An outcome was recorded. `completed_at` is stamped. |
| **Cancelled** | `canceled` | Taken out of the process before an outcome, with a cancel reason. `outcome` stays empty. **Spelling:** "cancelled" in everything people read (screen text, docs, PR descriptions); `canceled` only for the stored status value and code names (`isCanceled`). "Cancellation" has a double L either way. |

| Term | Meaning |
|---|---|
| **Pipeline** | The order above, Submitted → Checked-In → With Fixer → Completed (or Cancelled). Shown as "Item pipeline" in Metrics and as the queue's filter chips. |
| **Open item** | Not completed and not cancelled ("items open" in Metrics). |
| **Untouched item** | Submitted or Checked-In: nobody has picked it up yet. |
| **Active** | Not cancelled. An *active client* has at least one item that isn't cancelled. |
| **Waiting client** | A client whose every item is still Submitted or Checked-In ("clients waiting"). |

## Claiming and assigning

Two verbs for two people, one result: a fixer **claims** an item for themselves; the desk **assigns** it to a fixer. Either way the item is **With Fixer**. Where the screen describes the result rather than the action, say "with" ("With Maria", "already with Maria"), not "claimed by".

| Term | Meaning |
|---|---|
| **Claim** | A fixer scanning the ticket QR, typing their name, and starting work. Moves the item to With Fixer and, if the client opted in and the event has a template, texts the client. Buttons: "Claim & text client", "Claim without texting", "Claim this item". |
| **Assign to Fixer** | The desk giving a printed item to a fixer who took the ticket without scanning it ("Assign & text client", "Assign without texting"; then "Assigned to Maria."). Calls the same Edge Function via `claimAndNotify`, so the result is the same as a claim. |
| **Claimed At** (`assigned_at`) | When the item went to a fixer, by claim or assignment. A column in the work-order CSV; the name stays "Claimed At" so existing spreadsheets keep working. |
| **Summon** | The SMS that calls a client over when their item goes to a fixer. Stored in `sms_notifications` with `message_type = 'summon'`; sent at most once per item. |
| **Item actions** (`ItemActions.jsx`) | The row of five buttons on an unfinished item's card: Assign to Fixer, Add Back to Board, Record Outcome, Reprint Ticket, Cancel item. Always all five, in that order; the ones that don't apply to the item's status are disabled. |
| **Add Back to Board / unclaim** | Undoing a claim or assignment from the desk (`unclaim_work_order`): clears the fixer and returns the item to Checked-In. |
| **`claim-and-notify`** | The Supabase Edge Function that does a claim and sends the Twilio SMS. The only server-side code besides SQL. |

## Outcomes and reasons

| Term | Meaning |
|---|---|
| **Outcome** | How a completed item ended. Recording any outcome sets the status to Completed. |
| **Fixed** | Repaired. |
| **Diagnosed** | The problem was identified, but the item wasn't repaired at the event (for example, the client will order a part). |
| **Not Fixed** | Seen by a fixer but couldn't be repaired. Requires a **not-fixed reason**. |
| **Taken Home** | The client took the item home after it was seen, without a fix or a diagnosis. |
| **Not-fixed reason** (`not_fixed_reason`) | Why a Not Fixed item wasn't fixed: Spare parts not available, Spare parts too expensive, No way to open product, Repair information not available, Lack of equipment, Item too worn out, Beyond scope of event, Not enough time, Other. |
| **Cancel reason** (`cancel_reason`) | Why an item was cancelled: Disallowed Item, Registration Closed, Mistake, Never Checked In, Client left, Languished, Other. |
| **Languished** | Cancel reason: the item sat unclaimed until the event ended. |
| **Other + note** (`cancel_note`, `not_fixed_note`) | Picking "Other" reveals an optional free-text note. Notes are exported, so they must not contain names or contact details. |
| **Submit Repair Outcome / Record Outcome** | Recording an outcome: the fixer on the ticket page (`submit_fixer_outcome`), or a volunteer at the check-in desk. |
| **Edit Outcome / Undo Cancel** | Desk actions that reopen a completed or cancelled item. Undo returns it to Submitted if it was never printed, otherwise to Checked-In. |

## Portal and tabs

| Term | Meaning |
|---|---|
| **Portal** (`Portal.jsx`, `/admin`) | The one signed-in area for volunteers and admins. Linked from the check-in page as "Volunteer Portal". `/queue` redirects here. |
| **Sign-in gate** (`SignInGate`) | The card shown at `/admin` to anyone not signed in: volunteer password, or Continue with Google. |
| **Logout** | Signs out of the portal on this device only (other devices on the volunteer account stay signed in); the only way to lock a shared front-desk device. |
| **Queue tab** | The live list of clients for one event, filterable by status and searchable. Drills into the client detail screen. |
| **Client detail screen** (`CoordinatorVisitorDetail`) | The desk screen for one client: edit details, approve and print, assign, record outcomes, cancel, add items. |
| **Metrics tab** | Numbers for one or many events. |
| **Events tab** (admin) | Create events, open/close check-in, configure, show the check-in QR, export clients, send clients to Mailchimp. Headed "Event Admin". |
| **Admins tab** (admin) | Invite admins, see pending invites, rename/disable/enable/delete admins. |
| **Admin allowlist / pending invite** (`admin_allowlist`) | Emails approved to become admins but not yet signed in. |
| **App user** (`app_users`) | One row per admin who has signed in. Only `name` is directly editable. |
| **Disabled admin** | An admin whose `app_users.disabled` is set; they keep the account but get no admin rights. |

## Metrics

| Term | Meaning |
|---|---|
| **Clients** | Attendees in scope. Split into **public** and **volunteers** (clients with the volunteer flag, `is_volunteer`). |
| **Items** | Work orders in scope. **Avg per client** = items ÷ clients. |
| **Completed** | Items with status Completed: the denominator for outcome percentages. |
| **Fix rate** | Fixed ÷ completed. Shown per event, per category, per fixer, and over time. |
| **Success rate** | (Fixed + Diagnosed) ÷ completed, shown as "fixed or diagnosed". |
| **Cancellations** | Cancelled items by cancel reason. |
| **Median submitted → done / print → done** | Median time from when the item was submitted (or printed) to completion, completed items only. |
| **Unspecified** | A completed item with no outcome, or a Not Fixed item with no reason. |
| **Uncategorized** | An item with no category. |
| **Unrecognised values** | Values in the data that aren't in `constants.js`; listed after the canonical ones rather than dropped. |
| **Summary text** | The plain-text copy of the Metrics screen for pasting into an email or newsletter. |
| **Work-order CSV export** | Per-item export from the Metrics tab with no personal data (no name, email or phone). Includes the "Volunteer" column (the volunteer flag). |
| **Client export** | "Export Clients" on the Events tab: one row per client, with the "Volunteer" column (the volunteer flag) and the "Submitted" time. This one does contain personal data. |
| **Send to Mailchimp** | The Events tab button that adds an event's clients with a newsletter opt-in and an email to the Mailchimp audience as subscribed, with their first and last name, leaving anyone already there with their status (so unsubscribed stays unsubscribed). Done by the `send-to-mailchimp` Edge Function. Nothing is sent when the event doesn't collect email. |
| **Mailchimp tag** | The tag each sent client gets: `YYYYMMDD_First_Second_Client`, from the first two words of the event name after special characters are removed, joined by an underscore, e.g. `20261206_Tzu_Chi_Client` for "Tzu Chi Buddhist Foundation". The popup prefills it and the admin can edit it, to letters, digits and underscores only (`mailchimpTagProblem()`) (`mailchimpClientTag()` in `src/lib/mailchimpTag.js`). Used in Mailchimp to send a campaign to one event's clients. |

## Data, security and environments

| Term | Meaning |
|---|---|
| **PII** | Personally identifying information: names, emails, phones. Protected by RLS; kept out of metrics and the work-order export. |
| **RLS** | Postgres row-level security, the real enforcement of access levels, because the anon key ships to every browser. |
| **RPC** | A Postgres function called from the app (`checkin_visitor`, `submit_fixer_outcome`, `get_fixer_work_order`, `resolve_ticket_code`, `add_extra_work_order`, `unclaim_work_order`, `set_user_disabled`, `delete_app_user`). |
| **`can_access_queue()`** | True for an admin or the volunteer account; guards the PII tables. |
| **Before User Created hook** | The Supabase Auth hook (`hook_before_user_created`) that rejects Google sign-ups whose email isn't on the allowlist. |
| **Anon key / service-role key** | The public Supabase key every browser has, and the all-powerful server key used only by the Edge Function and tests. |
| **PROD / DEV** | The two Supabase projects: live event data, and the shared test project. `main` deploys to PROD; everything else to DEV. |
| **Local stack** | A Supabase instance on your own machine (API port 54331), rebuilt with `npm run db:reset`. |
| **Seed** (`supabase-seed.sql`) | Mock data for DEV and local only. |
| **Migration** | A hand-written `supabase-*.sql` file run in the SQL Editor; the order is the `MIGRATIONS` list in `scripts/db-reset.mjs`. |
| **Preview / Production deployment** | Vercel builds: Preview for `dev` and feature branches (DEV keys), Production for `main` (PROD keys). |
