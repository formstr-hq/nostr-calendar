# NIP-52E

## Private Calendar Events and Private Calendar Lists

`draft` `optional`

This NIP extends [NIP-52](https://github.com/nostr-protocol/nips/blob/master/52.md) with a privacy layer, adding:

- **Private time-based events** visible only to invited participants (kind `32678`)
- **Private day events** visible only to invited participants (kind `32681`)
- **Calendar event gift wraps** that deliver decryption keys to participants (NIP-59 kind `1059`; legacy kind `1052` is read)
- **Private calendar lists** — self-encrypted personal collections of event references (kind `32123`)
- **Legacy participant-removal tombstones** read for migration only (kind `84`)
- **Public busy lists** for declaring unavailability without leaking event details (kind `31926`)

---

## Motivation

NIP-52 defines public calendar events visible to everyone. Many real-world scheduling needs — personal appointments, private meetings, sensitive bookings — require events that are invisible to relay operators and the general public.

NIP-52E uses a **view key** pattern: event content is encrypted with a randomly generated keypair. The secret key ("view key") is distributed to each intended participant. This separates content encryption from identity and makes it easy to edit events without re-keying recipients.

---

## Event Kinds

| Kind  | Name | Type |
|-------|------|------|
| 32678 | Private Time-Based Calendar Event | Parameterized replaceable |
| 32681 | Private Day Event | Parameterized replaceable |
| 1059  | Calendar Event Gift Wrap | Regular (NIP-59 / NIP-17) |
| 1052  | Legacy Calendar Event Gift Wrap | Read-only migration support |
| 14    | Calendar Event Invitation Rumor | Unsigned (inside gift wrap; [NIP-17](https://github.com/nostr-protocol/nips/blob/master/17.md) "chat message" kind, reused) |
| 32123 | Private Calendar List | Parameterized replaceable |
| 84    | Legacy Participant Removal | Read-only tombstone migration support |
| 31926 | Public Busy List | Parameterized replaceable |

---

## View Key Pattern

Each private event is encrypted with an independent, randomly generated NIP-44 keypair:

1. Generate a random secret key: `viewSecretKey = generateSecretKey()`
2. Derive its public key: `viewPublicKey = getPublicKey(viewSecretKey)`
3. Compute a NIP-44 conversation key: `ck = nip44.getConversationKey(viewSecretKey, viewPublicKey)`
4. Encrypt content: `nip44.encrypt(JSON.stringify(innerTags), ck)`

This is a **self-encryption** pattern: the view key encrypts data to its own corresponding public key. Anyone who has `viewSecretKey` can derive `viewPublicKey` and decrypt.

The `viewSecretKey` is encoded as an `nsec` bech32 string (NIP-19) for storage and transfer.

Decryption:

```
viewSecretKey = nip19.decode(nsecViewKey).data
viewPublicKey = getPublicKey(viewSecretKey)
ck = nip44.getConversationKey(viewSecretKey, viewPublicKey)
innerTags = JSON.parse(nip44.decrypt(event.content, ck))
```

---

## 1. Private Time-Based Calendar Event (kind `32678`)

A private time-based calendar event. The equivalent of NIP-52 kind `31923`, but fully encrypted.

### Event Structure

```json
{
  "kind": 32678,
  "pubkey": "<author hex pubkey>",
  "created_at": <unix timestamp>,
  "tags": [["d", "<event d-tag>"]],
  "content": "<NIP-44 encrypted blob>",
  "id": "<event id>",
  "sig": "<signature>"
}
```

Only the `d` tag is public. All event data lives in the encrypted `content`.

### Encrypted Content

The plaintext is a JSON array of tags, serialized and then encrypted:

```json
[
  ["title", "<event title>"],
  ["description", "<event description>"],
  ["start", <unix timestamp in seconds>],
  ["end", <unix timestamp in seconds>],
  ["image", "<optional image URL>"],
  ["d", "<event d-tag>"],
  ["location", "<optional location>"],
  ["p", "<author hex pubkey>"],
  ["p", "<participant hex pubkey>"],
  ["L", "rrule"],
  ["l", "<RRULE string, e.g. FREQ=WEEKLY;BYDAY=MO>"],
  ["notification", "<enabled|disabled>"]
]
```

Required inner tags: `title`, `start`, `d`.
Optional inner tags: `description`, `end`, `image`, `location`, `p` (participants), `L`/`l` (RRULE for recurring events), `notification`.

Both regular and recurring events use kind `32678`. Recurring events are identified by the presence of `L`/`l` (RRULE) tags in the decrypted payload.

### Example

Published event (only `d` tag visible):

```json
{
  "kind": 32678,
  "pubkey": "ab12cd34ef56...",
  "created_at": 1700000000,
  "tags": [["d", "7f3a2b1c0e"]],
  "content": "BpGtXz3...<NIP-44 ciphertext>...Qm9lR",
  "id": "...",
  "sig": "..."
}
```

Decrypted inner tags (after applying the view key):

```json
[
  ["title", "Team Sync"],
  ["description", "Weekly alignment meeting"],
  ["start", 1700002800],
  ["end", 1700006400],
  ["image", ""],
  ["d", "7f3a2b1c0e"],
  ["location", "https://meet.example.com/abc"],
  ["p", "ab12cd34ef56..."],
  ["p", "12ab34cd56ef..."]
]
```

---

## 2. Private Day Event (kind `32681`)

A private date-based calendar event spanning one or more whole days. The equivalent of NIP-52 kind `31922`, but fully encrypted using the same view-key pattern as kind `32678`.

### Event Structure

```json
{
  "kind": 32681,
  "pubkey": "<author hex pubkey>",
  "created_at": <unix timestamp>,
  "tags": [["d", "<event d-tag>"]],
  "content": "<NIP-44 encrypted blob>",
  "id": "<event id>",
  "sig": "<signature>"
}
```

Only the `d` tag is public. All event data lives in the encrypted `content`.

### Encrypted Content

The plaintext is a JSON array of tags, serialized and then encrypted. Dates use the `YYYY-MM-DD` format from NIP-52 — not Unix timestamps:

```json
[
  ["title", "<event title>"],
  ["description", "<event description>"],
  ["start", "<YYYY-MM-DD>"],
  ["end", "<YYYY-MM-DD>"],
  ["image", "<optional image URL>"],
  ["d", "<event d-tag>"],
  ["location", "<optional location>"],
  ["p", "<author hex pubkey>"],
  ["p", "<participant hex pubkey>"],
  ["L", "rrule"],
  ["l", "<RRULE string, e.g. FREQ=YEARLY>"],
  ["notification", "<enabled|disabled>"]
]
```

Required inner tags: `title`, `start`, `d`.
Optional inner tags: `description`, `end` (exclusive end date; if absent the event spans only `start`), `image`, `location`, `p` (participants), `L`/`l` (RRULE for recurring events), `notification`.

The `end` date is **exclusive** (following NIP-52 convention): an event with `start: 2024-12-24` and `end: 2024-12-26` spans December 24–25.

### Example

Published event (only `d` tag visible):

```json
{
  "kind": 32681,
  "pubkey": "ab12cd34ef56...",
  "created_at": 1700000000,
  "tags": [["d", "4a1b2c3d0f"]],
  "content": "CqHzYw8...<NIP-44 ciphertext>...Rn2kS",
  "id": "...",
  "sig": "..."
}
```

Decrypted inner tags (after applying the view key):

```json
[
  ["title", "Company Offsite"],
  ["description", "Annual team offsite"],
  ["start", "2024-12-09"],
  ["end", "2024-12-13"],
  ["d", "4a1b2c3d0f"],
  ["location", "Lisbon, Portugal"],
  ["p", "ab12cd34ef56..."],
  ["p", "12ab34cd56ef..."]
]
```

---

## 3. Calendar Event Gift Wrap (kind `1059`; legacy `1052` read support)

When a private event is created, the author sends a [NIP-59](https://github.com/nostr-protocol/nips/blob/master/59.md) gift wrap to each participant (including themselves). The gift wrap carries the `viewKey` so participants can decrypt the event.

Recipients see incoming gift wraps as **invitations** — they must explicitly accept them to add the event to one of their calendars.

### Three-Layer NIP-59 Structure

**Layer 1 — Rumor** (kind `14`, unsigned, not broadcast):

The rumor kind is [NIP-17](https://github.com/nostr-protocol/nips/blob/master/17.md)'s `14` ("chat message"), reused deliberately so the invitation reads as a real DM in any NIP-17-compliant client, not just this app.

```json
{
  "kind": 14,
  "pubkey": "<sender hex pubkey>",
  "created_at": <unix timestamp>,
  "tags": [
    ["p", "<recipient hex pubkey>"],
    ["a", "<32678|32681>:<author hex pubkey>:<event d-tag>", "<relay hint URL>"],
    ["viewKey", "<nsec-encoded view secret key>"],
    ["signing_nsec", "<nsec-encoded ephemeral key the gift wrap is signed with>"]
  ],
  "content": "<sender display name> has invited you to the <event title> on <formatted date>",
  "id": "<rumor id>"
}
```

The `a` tag uses the standard NIP-01 parameterized address format: `kind:pubkey:d-tag`. Use `32678` for time-based events and `32681` for day events. The relay hint tells the recipient where to try fetching the private event first. See [Publishing Private Events](#publishing-private-events) for relay selection.

The `signing_nsec` tag is the nsec-encoding of the *same* ephemeral secret key the outer gift wrap (Layer 3) is signed with. It only ever exists inside the encrypted rumor, so only the recipient can read it — see "Recipient Deletion" below for why it's there. Invitations sent before this tag existed simply omit it; treat it as optional.

**Layer 2 — Seal** (kind `13`, signed by sender):
- `content`: `nip44Encrypt(recipientPubkey, JSON.stringify(rumor))`

**Layer 3 — Gift Wrap** (NIP-59 kind `1059`, signed by the same random ephemeral key referenced by `signing_nsec`):
- `content`: `nip44Encrypt(ephemeralKey, recipientPubkey, JSON.stringify(seal))`
- `tags`: `[["p", "<recipient hex pubkey>"], ["k", "1052"]]`

The `k` tag exists so this app can pick calendar-invitation wraps out from other NIP-59-wrapped content sharing the same outer kind (e.g. if a future change unifies gift-wrap kinds — see the NIP compliance track in `docs/REDESIGN_MASTER_PLAN.md`), without requiring readers to fully unwrap first. Its value is fixed at `"1052"` regardless of the wrap's actual kind, since it identifies the *invitation* semantic, not the wire kind.

### Fetching Gift Wraps

Clients dual-read during migration:

```
{ "kinds": [1059], "#p": ["<user hex pubkey>"], "#k": ["1052"] }
{ "kinds": [1052], "#p": ["<user hex pubkey>"] } // legacy
```

Unwrap: gift wrap → seal → rumor → extract the `a` tag coordinate and `viewKey`. Rumor kind and content are not otherwise validated — readers should tolerate both the current kind-`14` rumor and legacy kind-`52`, empty-content rumors from before this change.

### Recipient Deletion

Gift wraps are signed by a random ephemeral key that the recipient doesn't otherwise hold, so relays enforcing [NIP-09](./NIP-09.md) (deletion only accepted from the target event's own author) would normally never let the recipient delete an unwanted invitation. The `signing_nsec` rumor tag closes that gap: once decrypted, the recipient can sign a kind `5` deletion event (`["e", "<gift wrap id>"]`) with that same key and publish it, which NIP-09-compliant relays accept as coming from the wrap's own author.

No new kind `84` event is published. The Android background worker and local relay still fetch/filter legacy kind-84 tombstones so a dismissal made by an older client remains effective. If a legacy rumor lacks `signing_nsec`, the app publishes a signer-authored kind-5 NIP-09 deletion request as its fallback. The local relay filters observed NIP-09 `e`-tag tombstones before it delivers invitations.

### Invitation Acceptance

When the user accepts an invitation:

1. Build an event reference: `["{32678|32681}:{authorPubkey}:{dTag}", "{relayHint}", "{nsecViewKey}"]`
2. Add the reference to the user's chosen calendar list (kind `32123`)
3. Re-publish the updated calendar list

When the user dismisses an invitation, it is hidden locally and exactly one NIP-09 tombstone is published: it uses the gift-wrap key when `signing_nsec` is available, otherwise the active signer publishes the deletion request.

### Deduplication

Before displaying an invitation, check if the event's `d-tag` already exists in any of the user's calendar lists. If it does, skip the gift wrap silently (the user already has the event).

---

## 4. Private Calendar List (kind `32123`)

A private calendar list is a **self-encrypted**, parameterized replaceable event that organizes a user's private events into a named, colored collection. A user can have multiple calendar lists (e.g. "Work", "Personal", "Travel").

**Self-encryption**: The content is encrypted using NIP-44 with the user's own public key (via the signer). Only the user's private key can decrypt it. This keeps calendar lists private even on public relays.

### Event Structure

```json
{
  "kind": 32123,
  "pubkey": "<user hex pubkey>",
  "created_at": <unix timestamp>,
  "tags": [["d", "<calendar d-tag>"]],
  "content": "<NIP-44 self-encrypted blob>",
  "id": "<event id>",
  "sig": "<signature>"
}
```

### d-tag Derivation

The `d` tag can be the first 16 hex characters (8 bytes) of the SHA-256 hash of `"<title>:<created_at>"`:

```
d = SHA-256("<title>:<created_at>").slice(0, 16)
```

Because parameterized replaceable events are scoped to `kind:pubkey:d`, the `d` tag only needs to be unique per author — a short, deterministic hash is sufficient. Using the title and creation time (rather than a random UUID) makes the identifier stable and reproducible from the same inputs.

Example: title `"Work"`, `created_at` `1700000000` → `d = SHA-256("Work:1700000000").slice(0, 16)`

### Encryption and Decryption

```
// Encrypt
encryptedContent = signer.nip44Encrypt(userPubkey, JSON.stringify(innerTags))

// Decrypt
plaintext = signer.nip44Decrypt(event.pubkey, event.content)
// event.pubkey == userPubkey, completing the self-encryption round-trip
```

### Encrypted Inner Tags

```json
[
  ["title", "<calendar name>"],
  ["content", "<optional calendar description>"],
  ["color", "<hex color code, e.g. #4285f4>"],
  ["notifications", "disabled"],
  ["a", "32678:<authorPubkey>:<eventDTag>", "<relayUrl>", "<nsecViewKey>"],
  ["a", "32681:<authorPubkey>:<eventDTag>", "<relayUrl>", "<nsecViewKey>"]
]
```

**Inner tag reference:**

| Tag | Required | Description |
|-----|----------|-------------|
| `title` | Yes | Display name of the calendar |
| `content` | No | Calendar description (use empty string if omitted) |
| `color` | No | Hex color code for UI theming |
| `notifications` | No | `"disabled"` to mute all notifications for this calendar; omit to enable |
| `a` | Repeated | Event reference (see below) |

### Event Reference Format

Each `a` tag in the decrypted inner tags is an event reference with this structure:

```
["a", "{kind}:{authorPubkey}:{eventDTag}", "{relayUrl}", "{nsecViewKey}"]
```

| Position | Content |
|----------|---------|
| `[0]` | `"a"` |
| `[1]` | NIP-01 parameterized address: `kind:hex-pubkey:d-tag` |
| `[2]` | Relay hint URL (empty string if none) |
| `[3]` | `nsec`-encoded view secret key for decrypting the referenced event |

### Full Example

Raw event on relay (only `d` tag visible to anyone):

```json
{
  "kind": 32123,
  "pubkey": "ab12cd34...",
  "created_at": 1700000000,
  "tags": [["d", "a3f8c21b4d7e9012"]],
  "content": "Bx7Tz2...<NIP-44 ciphertext>...kR3mP",
  "id": "...",
  "sig": "..."
}
```

Decrypted inner tags:

```json
[
  ["title", "Work"],
  ["content", "Work meetings and deadlines"],
  ["color", "#1a73e8"],
  ["a", "32678:ab12cd34...:7f3a2b1c0e", "wss://relay.damus.io/", "nsec1xyz..."],
  ["a", "32678:ab12cd34...:9d8e7f6a5b", "wss://relay.damus.io/", "nsec1abc..."]
]
```

### Deletion

Calendar lists are deleted with a NIP-09 kind `5` event that references both:
- The calendar list's event ID (`e` tag)
- The parameterized address `32123:<pubkey>:<d-tag>` (`a` tag)

### Visibility Toggle

Whether a calendar list is shown or hidden in the UI is **client-side only** and not stored in the Nostr event. Clients should persist visibility state locally.

---

## 5. Public Busy List (kind `31926`)

A public busy list declares when a user is unavailable — without revealing why or with whom. It is a parameterized replaceable event with an empty `content` field so no private details are ever leaked.

Any calendar client that knows a user's pubkey can fetch their busy list and render unavailable blocks. This enables free/busy visibility across clients without sharing event content.

There are two forms: **monthly** (one event per calendar month, updated whenever a new event is added or removed) and **recurring** (a single event holding repeating busy blocks expressed as RRULE strings, useful for standing commitments like weekly meetings or working hours). This is done to keep the event size reasonable.

### Monthly Busy List

One event per author per month. The `d` tag is the month in `YYYY-MM` format.

```json
{
  "kind": 31926,
  "pubkey": "<user hex pubkey>",
  "created_at": 1700000000,
  "tags": [
    ["d", "2024-12"],
    ["t", "2024-12"],
    ["t", "busy"],
    ["block", "1733230800", "1733232600"],
    ["block", "1733320800", "1733323200"]
  ],
  "content": ""
}
```

| Tag | Values | Required | Description |
|-----|--------|----------|-------------|
| `d` | `YYYY-MM` | Yes | Replacement key; one event per author per month |
| `t` | `YYYY-MM` | Yes | Queryable month hashtag for relay-side filtering |
| `t` | `"busy"` | Yes | Secondary tag for discovery |
| `block` | `<start-unix-sec>`, `<end-unix-sec>` | Repeated | Unavailable time range. All values in Unix seconds. Repeat for multiple blocks within the month |

`content` MUST be the empty string. No titles, descriptions, or participant information may appear anywhere in the event.

Since this is parameterized replaceable, publishing a new version replaces the old one. Clients MUST include all blocks for the month in each published version — partial updates are not supported.

### Recurring Busy List

A single event holds standing commitments that repeat indefinitely. The `d` tag is the literal string `"recurring"`, distinguishing it from month-keyed events.

```json
{
  "kind": 31926,
  "pubkey": "<user hex pubkey>",
  "created_at": 1700000000,
  "tags": [
    ["d", "recurring"],
    ["t", "busy"],
    ["block", "1733230800", "1733232600", "FREQ=WEEKLY;BYDAY=MO,WE,FR"],
    ["block", "1733284800", "1733288400", "FREQ=DAILY"]
  ],
  "content": ""
}
```

| Tag | Values | Required | Description |
|-----|--------|----------|-------------|
| `d` | `"recurring"` | Yes | Identifies this as the recurring busy list |
| `t` | `"busy"` | Yes | Secondary tag for discovery |
| `block` | `<start-unix-sec>`, `<end-unix-sec>`, `<rrule>` | Repeated | A recurring unavailable range. `start` and `end` define the **first occurrence**. `rrule` is a bare RFC 5545 RRULE value (no `RRULE:` prefix). The duration of each occurrence equals `end − start` seconds |

The `rrule` value follows [RFC 5545 §3.8.5.3](https://www.rfc-editor.org/rfc/rfc5545#section-3.8.5.3). The `start` timestamp of the `block` tag serves as `DTSTART`; clients MUST NOT include `DTSTART` inside the RRULE string itself.

#### Example expansion

```
["block", "1733230800", "1733232600", "FREQ=WEEKLY;BYDAY=MO"]
```

`end − start = 1800 s` (30 minutes). Starting from Unix timestamp `1733230800` (a Monday), this block recurs every Monday for 30 minutes. Clients expand all occurrences within the date range they are querying and treat each as an unavailable block.

### Querying Busy Lists

Fetch both monthly and recurring busy lists for a user in one subscription:

```json
{ "kinds": [31926], "authors": ["<user-pubkey>"] }
```

Filter client-side: events whose `d` tag matches `YYYY-MM` are monthly; the event with `d = "recurring"` contains RRULE-based blocks.

To fetch only specific months (e.g. December 2024):

```json
{ "kinds": [31926], "authors": ["<user-pubkey>"], "#t": ["2024-12", "busy"] }
```

Note: this filter will not return the recurring event, so always fetch it separately or use the unfiltered query when checking availability.

### Client Directives

- Clients MUST NOT include any private details (titles, participants, locations) in busy list events. `content` MUST always be the empty string.
- Clients SHOULD update the relevant monthly busy list whenever a private event that occupies a time block is created, edited, or deleted.
- Clients SHOULD publish or update the recurring busy list whenever the user creates or removes a recurring private event.
- For the above 2 cases, clients SHOULD ideally ask the user if they want a calendar event added to their public busy list.
- When evaluating whether a time slot is free, clients MUST expand all recurring `block` entries for the date range under consideration and union them with the relevant monthly blocks.
- Clients SHOULD fetch the recurring busy list alongside monthly busy lists whenever computing availability for any date range.

---

## 6. Legacy Participant Removal (kind `84`)

Kind `84` is no longer part of the active protocol and is never newly
published. Clients may fetch it only as a legacy tombstone filter, preserving
dismissals made by older Calendar clients.

---

## Relay Hints

Private events, gift wraps, and calendar lists span multiple parties and relays. Correct relay selection is critical: a stale or missing hint means participants cannot fetch the event.

### Publishing Private Events

When publishing a private event (kind `32678` or `32681`), the author MUST choose relays that all participants can read. The recommended strategy is:

1. Fetch each participant's NIP-65 relay list (kind `10002`).
2. Collect their **inbox** (read) relays.
3. Publish the event to the union of the author's own write relays and all participants' inbox relays.

When a relay accepts a new private event, the invitation URL, gift wrap rumor
and calendar list MUST use the same accepting relay as their **relay hint**.
Calendar uses the first acceptance. If the publish times out or remains
queued without an acknowledgement, Calendar uses the first configured relay
or the first default relay as a provisional hint. Recipients may need to
retry until the event reaches a relay.

### Sending Gift Wraps

Each new gift wrap (kind `1059`) is addressed to a single recipient and MUST be published to that recipient's inbox relays. The app continues to read legacy kind-`1052` wraps during migration. Do not publish gift wraps only to the author's own relays — the recipient may never see them.

The rumor inside the gift wrap carries the relay hint selected above in its `a` tag.

### Relay Hints in Calendar Lists

The relay hint stored in each `a` tag inside a kind `32123` calendar list must remain accurate over time:

- **At creation**: store the relay hint returned from the event publish step above.
- **After editing**: if the event is re-published (e.g., to additional relays), update the calendar list's relay hint to a relay that has the latest version.
- **At acceptance**: when a recipient accepts an invitation, they MUST extract the relay hint from the gift wrap's rumor `a` tag and store it verbatim in their calendar list entry. This is the relay the author chose as the canonical fetch point.
- **Stale hints**: if a fetch against the stored hint fails, clients SHOULD retry against their known relay set before treating the event as missing. Clients SHOULD then update the stored hint to a relay that responded successfully.

---

## Complete Protocol Flows

### Creating a Private Event

Use kind `32678` for time-based events (`start`/`end` as Unix timestamps) and kind `32681` for day events (`start`/`end` as `YYYY-MM-DD` dates).

```
1. Generate viewSecretKey (random)
2. Build inner tags array: [["title", ...], ["start", ...], ...]
   (use Unix timestamps for 32678; use YYYY-MM-DD strings for 32681)
3. content = nip44.encrypt(JSON.stringify(innerTags),
             nip44.getConversationKey(viewSecretKey, getPublicKey(viewSecretKey)))
4. Determine target relays:
   - Fetch NIP-65 relay lists (kind 10002) for all participants
   - targetRelays = union(author write relays, all participant inbox relays)
5. Publish { kind: 32678|32681, tags: [["d", dTag]], content } to targetRelays
   - relayHint = one relay from targetRelays that accepted the event
6. Build event ref: ["32678|32681:{authorPubkey}:{dTag}", "{relayHint}", "{nsec(viewSecretKey)}"]
7. Add event ref to creator's calendar list (kind 32123), re-encrypt, re-publish
8. Update the relevant month's busy list (kind 31926) with the event's time block
9. Generate ephemeralKey (random) — signs the gift wrap, shared with each participant below
10. For each participant (including creator):
   a. Create rumor (kind 14):
      tags: [["p", "{participantPubkey}"],
             ["a", "32678|32681:{authorPubkey}:{dTag}", "{relayHint}"],
             ["viewKey", "{nsec(viewSecretKey)}"],
             ["signing_nsec", "{nsec(ephemeralKey)}"]]
      content: "{senderDisplayName} has invited you to the {title} on {formattedDate}"
   b. Seal (kind 13): encrypt rumor for recipient using sender's key
   c. Gift Wrap (kind 1059): encrypt seal using ephemeralKey, tags: [["p", recipientPubkey], ["k", "1052"]]
   d. Fetch recipient's NIP-65 inbox relays → publish gift wrap there
```

For new private events, the editor can start public NIP-65 reads when a
participant is selected. It also reads the sender's public profile. Relays
can see those public-key queries even if the draft is cancelled. No event
content, view keys or invitations are sent during this preparation.
The editor reuses pending and completed reads for up to one minute for the
same sender, relays and worker generation. The worker uses its latest routing
data at publish time. Only the final participants receive invitations.

Once Save has obtained the event relay hint and sender profile, invitations
can be signed while recipient relay discovery finishes. The rumor uses the
already resolved sender pubkey, which must match the signed seal's author.
The editor waits for recipient discovery before sending any invitation.

The Calendar editor can publish the list update from step 7 alongside the
signed invitations from step 10. Both depend on the original event's relay
hint. The editor waits for both publish results and tracks them separately
for retries.

### Receiving and Accepting an Invitation

```
1. Subscribe to new and legacy formats: `{ kinds: [1059], "#p": [myPubkey], "#k": ["1052"] }` and `{ kinds: [1052], "#p": [myPubkey] }`.
2. For each gift wrap received:
   a. Unwrap: gift wrap → seal → rumor
   b. Extract event coordinate, relayHint, viewKey, and (if present) signingNsec from rumor tags
   c. Check if event d-tag already exists in any calendar list → skip if so
   d. Fetch from relayHint first, then fall back to known relays:
      { kinds: [32678, 32681], "#d": [eventDTag], authors: [authorPubkey] }
   e. Decrypt with viewKey → display as pending invitation
3. User accepts:
   a. Build event ref: [coordinate, relayHint, nsecViewKey]
      (relayHint comes from the rumor's a tag — the author's chosen fetch relay)
   b. Add to chosen calendar list (kind 32123), re-publish
4. User dismisses: hide locally and publish exactly one kind-5 NIP-09 tombstone. If
   `signingNsec` is present, sign it with that ephemeral key so relays can remove the gift wrap;
   otherwise publish the deletion request with the active signer. The local relay enforces
   observed NIP-09 `e`-tag tombstones before delivering an invitation; it still reads legacy
   kind-84 tombstones but never publishes them.
```

### Loading Calendar Events at Startup

```
1. Fetch own calendar lists: { kinds: [32123], authors: [myPubkey] }
2. Self-decrypt each list → extract event refs
3. Parse each ref to get: kind, authorPubkey, eventDTag, relayUrl, viewKey
4. Fetch events, prioritising the stored relay hint per event:
   { kinds: [32678, 32681], "#d": [dTags], authors: [authorPubkeys] }
   (send each request to its relay hint first; merge fallback relays for any misses)
5. Decrypt each event: viewPrivateKey = decode(nsecViewKey),
   innerTags = JSON.parse(nip44.decrypt(event.content,
                          getConversationKey(viewPrivateKey, getPublicKey(viewPrivateKey))))
6. Associate each event with its calendar (for color theming, visibility)
7. Deduplicate by event d-tag, keeping the higher created_at version
8. For any event that was fetched from a relay other than its stored hint,
   update the calendar list entry with the new relay hint and re-publish
```

---

## Security Considerations

- **Relay metadata**: Even with encrypted content, relay operators can observe that a user publishes kind `32123` events and receives kind `1059` gift wraps (or legacy `1052` wraps). Event frequency and timing are not hidden.
- **View key distribution**: Once a `viewKey` is shared via gift wrap, the recipient can share it further. There is no technical enforcement of access control beyond key distribution.
- **Calendar list privacy**: Self-encryption (encrypted to own pubkey) means no one else can read the list — but it also means losing the private key means losing all calendar data.
- **Gift wrap sender privacy**: NIP-59 gift wraps use ephemeral keys for the outer wrap, obscuring the sender's identity from relay operators. The seal layer uses the sender's actual key to authenticate to the recipient.
- **No forward secrecy**: If a `viewKey` is compromised, all past and future versions of the event (same `d-tag`) are readable. Rotating the key requires publishing a new event with a new `viewKey` and re-sharing it.
- **Busy list granularity**: Monthly busy lists reveal *when* a user is unavailable but not the reason. Publishing very short or very precise blocks may allow inference about the nature of events. Clients MAY round block boundaries to reduce this risk.
