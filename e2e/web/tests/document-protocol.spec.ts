import { test, expect } from "@playwright/test";
import {
  finalizeEvent,
  getPublicKey,
  nip19,
  nip44,
  matchFilters,
  type Event,
} from "nostr-tools";
import {
  documentTags,
  documentsFromTags,
  parseDocumentInput,
  buildDocumentUrl,
} from "../../../src/utils/documentLink";
import { encodeNKeys } from "../../../src/utils/documentKeys";
import {
  discoverDocuments,
  resolveDocument,
  type DocumentReader,
} from "../../../src/nostr/documentDiscovery";

const sk = new Uint8Array(32).fill(1),
  other = new Uint8Array(32).fill(2),
  vk = new Uint8Array(32).fill(3);
const owner = getPublicKey(sk),
  editor = getPublicKey(other);
const hex = Buffer.from(vk).toString("hex");
const encrypt = (s: string, key = sk) =>
  nip44.encrypt(s, nip44.getConversationKey(key, getPublicKey(key)));
const naddr = (d = "doc", pubkey = owner, relays: string[] = []) =>
  nip19.naddrEncode({ kind: 33457, pubkey, identifier: d, relays });
const event = (
  kind: number,
  d: string,
  content: string,
  key = sk,
  created_at = 100,
  extra: string[][] = [],
) =>
  finalizeEvent({ kind, tags: [["d", d], ...extra], content, created_at }, key);
const reader = (events: Event[]): DocumentReader => ({
  pubkey: owner,
  fetch: async (filters) => events.filter((e) => matchFilters(filters, e)),
  decryptOwn: async (content) =>
    nip44.decrypt(content, nip44.getConversationKey(sk, owner)),
});

test("Pages URLs validate addresses, reuse nkeys and discard edit secrets", () => {
  const doc = parseDocumentInput(
    `https://pages.formstr.app/doc/${naddr()}#${encodeNKeys({ viewKey: hex, editKey: "private-edit-secret" })}`,
  )!;
  expect(doc).toEqual({ naddr: naddr(), viewKey: hex });
  expect(buildDocumentUrl(doc, true)).toBe(
    `https://pages.formstr.app/doc/${naddr()}#${encodeNKeys({ viewKey: hex })}`,
  );
  for (const input of [
    "javascript:alert(1)",
    `https://evil.test/doc/${naddr()}`,
    `https://pages.formstr.app/device/${naddr()}`,
    `${naddr()}?viewKey=${hex}`,
    `${naddr()}#broken`,
    nip19.naddrEncode({ kind: 30168, pubkey: owner, identifier: "form" }),
    `${naddr()}#${encodeNKeys({ viewKey: "bad" })}`,
  ])
    expect(parseDocumentInput(input)).toBeNull();
});

test("public serialization and parsing cannot leak private titles or capabilities; private tags round-trip", () => {
  const docs = [
    { naddr: naddr(), title: "Secret title", viewKey: hex },
    { naddr: naddr("doc", owner, ["wss://relay.example"]), title: "Duplicate" },
  ];
  expect(documentTags(docs, false)).toEqual([["document", naddr()]]);
  expect(documentsFromTags(documentTags(docs, true), false)).toEqual([
    { naddr: naddr() },
  ]);
  expect(documentsFromTags(documentTags(docs, true), true)).toEqual([docs[0]]);
  expect(buildDocumentUrl(docs[0], false)).not.toContain("#");
  const ciphertext = encrypt(JSON.stringify(documentTags(docs, true)), vk);
  expect(ciphertext).not.toContain("Secret title");
  expect(
    documentsFromTags(
      JSON.parse(
        nip44.decrypt(
          ciphertext,
          nip44.getConversationKey(vk, getPublicKey(vk)),
        ),
      ),
      true,
    ),
  ).toEqual([docs[0]]);
});

test("personal discovery decrypts metadata, resolves latest, deduplicates and filters authorized deletions", async () => {
  const latest = event(33457, "doc", encrypt("# New title"), sk, 102);
  const deleted = event(33457, "gone", encrypt("# Deleted"));
  const rows = [
    event(33457, "doc", encrypt("# Old")),
    latest,
    event(
      34579,
      `33457:${owner}:doc`,
      encrypt(JSON.stringify({ title: "Renamed", tags: [] })),
    ),
    deleted,
    event(5, "delete", "", sk, 103, [["a", `33457:${owner}:gone`]]),
    event(5, "forgery", "", other, 104, [["e", latest.id]]),
  ];
  const result = await discoverDocuments(reader(rows));
  expect(result.documents).toEqual([
    { naddr: naddr(), title: "Renamed", source: "personal" },
  ]);
});

test("shared discovery follows encrypted metadata and restricted roster without exposing stored keys", async () => {
  const root = `33457:${editor}:shared`;
  const rows = [
    event(
      34579,
      root,
      encrypt(JSON.stringify({ viewKey: hex, editKey: "never-return" })),
    ),
    event(
      34579,
      root,
      encrypt(
        JSON.stringify({
          mode: "restricted",
          title: "Shared title",
          members: [{ pubkey: owner, role: "editor" }],
        }),
        vk,
      ),
      other,
    ),
    event(33457, "shared", encrypt("# Owner version", vk), other),
    event(33457, "shared", encrypt("# Editor version", vk), sk, 101),
  ];
  const result = await discoverDocuments(reader(rows));
  expect(
    result.documents.find((d) => d.naddr === naddr("shared", editor)),
  ).toEqual({
    naddr: naddr("shared", editor),
    title: "Shared title",
    source: "shared",
  });
  expect(JSON.stringify(result.documents)).not.toContain(hex);
  rows.push(event(5, "deleted", "", other, 102, [["a", root]]));
  expect(
    await resolveDocument(
      { naddr: naddr("shared", editor), viewKey: hex },
      reader(rows),
    ),
  ).toBeNull();
});

test("open roster resolves capability room, skips undecryptable spam and event-id deletions", async () => {
  const rows = [
    event(
      34579,
      `33457:${owner}:open`,
      encrypt(JSON.stringify({ mode: "open" }), vk),
    ),
    event(33457, "open", encrypt("# Open editor", vk), other, 101, [
      ["a", getPublicKey(vk)],
    ]),
    event(33457, "spam", encrypt("# Spam"), sk, 105, [["a", getPublicKey(vk)]]),
  ];
  const doc = { naddr: naddr("open"), viewKey: hex };
  expect((await resolveDocument(doc, reader(rows)))?.title).toBe("Open editor");
  rows.push(event(5, "deleted", "", other, 106, [["e", rows[1].id]]));
  expect(await resolveDocument(doc, reader(rows))).toBeNull();
});

test("personal discovery uses one relay snapshot regardless of document count", async () => {
  const rows = Array.from({ length: 40 }, (_, i) =>
    event(33457, `bulk-${i}`, encrypt(`# Document ${i}`)),
  );
  const base = reader(rows);
  let reads = 0;
  const result = await discoverDocuments({
    ...base,
    fetch: async (filters) => {
      reads++;
      return base.fetch(filters);
    },
  });
  expect(result.documents).toHaveLength(40);
  expect(reads).toBe(1);
});

test("shared lookups are batched and personal results arrive before a slow shared lookup", async () => {
  const roots = ["one", "two"].map((d) => `33457:${editor}:${d}`);
  const rows = [
    event(33457, "personal", encrypt("# Available now")),
    ...roots.map((root) =>
      event(34579, root, encrypt(JSON.stringify({ viewKey: hex }))),
    ),
    ...["one", "two"].map((d) => event(33457, d, encrypt(`# ${d}`, vk), other)),
  ];
  const base = reader(rows);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let sawPersonal!: () => void;
  const personal = new Promise<void>((resolve) => {
    sawPersonal = resolve;
  });
  let reads = 0;
  const pending = discoverDocuments(
    {
      ...base,
      fetch: async (filters) => {
        reads++;
        if (reads > 1) await gate;
        return base.fetch(filters);
      },
    },
    (doc) => {
      if (doc.title === "Available now") sawPersonal();
    },
  );
  await personal;
  // Shared documents have not completed, but the personal document is usable.
  release();
  const result = await pending;
  expect(result.documents).toHaveLength(3);
  expect(reads).toBe(4); // initial owner snapshot + shared rosters/content/deletions
});

test("attached shared pages use their existing key without owner decryption or exposing credentials", async () => {
  const rows = [
    event(33457, "attached", encrypt("# Attached page", vk)),
    event(
      34579,
      `33457:${owner}:attached`,
      encrypt(
        JSON.stringify({
          v: 2,
          mode: "restricted",
          tags: [],
          members: [],
        }),
        vk,
      ),
      sk,
      101,
      [["owner_view_key", encrypt(hex)]],
    ),
  ];
  const base = reader(rows);
  let decryptions = 0;
  const result = await discoverDocuments(
    {
      ...base,
      decryptOwn: async () => {
        decryptions++;
        throw new Error("Shared roster must use the attached key");
      },
    },
    undefined,
    [{ naddr: naddr("attached"), viewKey: hex }],
  );
  expect(decryptions).toBe(0);
  expect(result.incomplete).toBe(false);
  expect(result.documents).toEqual([
    { naddr: naddr("attached"), title: "Attached page", source: "personal" },
  ]);
  expect(JSON.stringify(result)).not.toContain(hex);
});

test("owner discovery uses the newest roster key in either relay order", async () => {
  const root = `33457:${owner}:doc`;
  const roster = JSON.stringify({ v: 2, mode: "open", members: [] });
  const old = event(34579, root, encrypt(roster, vk), sk, 100, [
    ["owner_view_key", encrypt(hex)],
  ]);
  const page = event(33457, "doc", encrypt("# First", vk), sk, 100, [
    ["a", getPublicKey(vk)],
  ]);
  const nextKey = new Uint8Array(32).fill(4);
  const nextHex = Buffer.from(nextKey).toString("hex");
  const wrapped = encrypt(nextHex);
  const updated = event(34579, root, encrypt(roster, nextKey), sk, 102, [
    ["owner_view_key", wrapped],
  ]);
  const edited = event(
    33457,
    "doc",
    encrypt("# Updated", nextKey),
    other,
    103,
    [["a", getPublicKey(nextKey)]],
  );
  const rows = [old, page, updated, edited];
  for (const snapshot of [rows, [...rows].reverse()]) {
    const base = reader(snapshot);
    const calls: string[] = [];
    const result = await discoverDocuments({
      ...base,
      decryptOwn: async (ciphertext) => {
        calls.push(ciphertext);
        return base.decryptOwn(ciphertext);
      },
    });
    expect(calls).toEqual([wrapped]);
    expect(result).toEqual({
      documents: [{ naddr: naddr(), title: "Updated", source: "personal" }],
      incomplete: false,
    });
  }
});

test("a roster tag must unwrap for the owner and match the encrypted roster", async () => {
  const root = `33457:${owner}:doc`;
  const page = event(33457, "doc", encrypt("# Private", vk), sk, 100, [
    ["a", getPublicKey(vk)],
  ]);
  for (const wrapped of [
    hex,
    encrypt(hex, other),
    encrypt("malformed"),
    encrypt(Buffer.from(other).toString("hex")),
  ]) {
    const roster = event(
      34579,
      root,
      encrypt(JSON.stringify({ v: 2, mode: "open" }), vk),
      sk,
      101,
      [["owner_view_key", wrapped]],
    );
    const result = await discoverDocuments(reader([page, roster]));
    expect(result).toEqual({ documents: [], incomplete: true });
  }
});
