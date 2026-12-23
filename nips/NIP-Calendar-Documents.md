# Calendar document attachments

## Nostr layer inputs for Pages attachments

Calendar discovers Pages documents, creates them from the event editor and
attaches them to public, private and recurring events. Each repeatable
`document` tag identifies the owner's kind 33457 root by its NIP-19 `naddr`.
The address stays the same across edits by different authors.

- Public events include only `["document", "<naddr>"]`. Readers ignore any
  additional fields.
- Private events store `["document", "<naddr>", "<viewKey or empty>", "<title or empty>"]`
  inside the NIP-44 encrypted content. Outer tags and invitation envelopes
  contain no document details.

Selecting an existing page adds a reference and leaves permissions unchanged.
Private events preserve any authorized viewKey already on an attachment.
Calendar never stores edit keys, signing secrets or arbitrary URL parameters.

The document row opens `https://pages.formstr.app/doc/<naddr>`. For a private
attachment with a key, Calendar appends `#<nkeys>` using the Pages bech32 TLV
codec. Anyone with the link inherits its access. Removing a participant from
the event does not revoke a link they already received.

## Create and attach

Calendar signs kind 33457 with a random UUID in `d` and encrypted Markdown
`# <title>\n\n<body>`. For public events the page is personal. The signer
encrypts the Markdown to the owner with NIP-44 and the event carries only the
address.

For private events Calendar generates a 32-byte viewKey and encrypts the
Markdown using the key's NIP-44 self-conversation. The owner signs one kind
34579 event with `d = 33457:<owner>:<document-id>`. Participant access
determines its contents.

- **View only** (default) uses only the `d` tag on each event. The signer
  encrypts `{"tags":[],"viewKey":"<hex>"}` to the owner as the 34579 content.
  Pages reads revisions signed by the owner.
- **Can edit** adds `["a", getPublicKey(viewKey)]` to kind 33457. Holders
  of the key can publish revisions to this room. Kind 34579 carries the
  open roster encrypted with the viewKey and a copy of the hex key encrypted
  to the owner in the public `owner_view_key` tag.

```json
{
  "kind": 34579,
  "pubkey": "<owner>",
  "tags": [
    ["d", "33457:<owner>:<document-id>"],
    ["owner_view_key", "<NIP-44 ciphertext of the 64-character hex viewKey>"]
  ],
  "content": "<encrypted v2 roster>"
}
```

The initial roster contains `{"v":2,"mode":"open","title":"<title>","tags":[],"members":[]}`.
Pages regenerates the encrypted tag on every roster write. The shared JSON
excludes the viewKey and editKey.

Calendar signs all required records before publishing. If any record receives
no relay acceptance, the outbox queues it and the editor displays a notice.
Cancelling the event leaves the created page in Pages.

## Discovery

Use the current Calendar signer and local-relay transport. Fetch authored 33457
content, 34579 metadata and kind 5 deletions in one snapshot. Use the newest
event per address, breaking timestamp ties by ascending event ID. Queue signer
decryptions and batch shared lookups by stage. Results appear as they resolve.

The signer decrypts personal content and per-user metadata. For an editable
page, My Docs checks that the roster author owns the root, decrypts
`owner_view_key` and verifies that the key opens that roster before querying
the room. A key on the current event attachment can be used directly.
Picker results omit all keys.

Calendar decrypts shared content and owner rosters using the viewKey's NIP-44
self-conversation. Restricted groups query the owner and roster editors.
Open groups query the room (`getPublicKey(viewKey)`) in `a` tags.
Only decryptable authorized content contributes titles, with metadata/roster
renames preferred over the first nonempty Markdown line. Group tips follow
Pages' five-minute future timestamp clamp and ascending-id tie break.

Honor author-matched kind-5 event deletions and owner root tombstones. Shared
editor deletions cannot delete another author's document. Discovery is a bounded
relay snapshot. Pages checks access when the document opens.

Device-only pages and keys stored solely in Pages' IndexedDB are unavailable
to Calendar. Missing relay data, revoked keys or signer refusal can leave
partial results.

## Compatibility

Existing pages and attachments keep their original format. Untagged
rosters open with a known key or share link. Clients that ignore
`owner_view_key` may drop it on roster replacement, so the owner may need
the link on a new device. Clients that ignore `document` tags can drop
attachments when saving an event.
