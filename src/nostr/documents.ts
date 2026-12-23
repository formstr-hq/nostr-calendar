import {
  generateSecretKey,
  getPublicKey,
  nip19,
  nip44,
  type Event,
} from "nostr-tools";
import { bytesToHex } from "nostr-tools/utils";
import { signerManager } from "../common/signer";
import { fetchAll } from "./fetch";
import {
  discoverDocuments,
  OWNER_VIEW_KEY_TAG,
  type DocumentReader,
  type DocumentSummary,
} from "./documentDiscovery";
import { buildAndSign, publishSignedEvent } from "./core";
import type { IDocumentAttachment } from "../utils/types";

async function reader(relays: string[]): Promise<DocumentReader> {
  const signer = await signerManager.getSigner();
  const pubkey = await signer.getPublicKey();
  if (!signer.nip44Decrypt) throw new Error("DOCUMENT_DECRYPT_UNAVAILABLE");
  const snapshots = new Map<string, Promise<Event[]>>();
  let decryptQueue: Promise<unknown> = Promise.resolve();
  return {
    pubkey,
    fetch: (filters) => {
      const key = JSON.stringify(filters);
      let snapshot = snapshots.get(key);
      if (!snapshot) {
        snapshot = fetchAll(filters, { relays });
        snapshots.set(key, snapshot);
      }
      return snapshot;
    },
    decryptOwn: (content) => {
      const result = decryptQueue.then(() =>
        signer.nip44Decrypt!(pubkey, content),
      );
      decryptQueue = result.catch(() => undefined);
      return result;
    },
  };
}
export async function fetchMyDocuments(
  relays: string[],
  onDocument?: (document: DocumentSummary) => void,
  knownDocuments: IDocumentAttachment[] = [],
) {
  return discoverDocuments(await reader(relays), onDocument, knownDocuments);
}
export type DocumentAccess = "personal" | "view" | "edit";

/** Match Pages read-only links; editable pages use its v2 open roster. */
export async function createDocument(
  title: string,
  body: string,
  expectedPubkey: string,
  access: DocumentAccess,
) {
  const signer = await signerManager.getSigner();
  const pubkey = await signer.getPublicKey();
  if (pubkey !== expectedPubkey || !signer.nip44Encrypt)
    throw new Error("DOCUMENT_SIGNER_UNAVAILABLE");
  const safeTitle = title
    .trim()
    .replace(/[\r\n]+/g, " ")
    .slice(0, 200);
  if (!safeTitle) throw new Error("DOCUMENT_TITLE_REQUIRED");
  const markdown = `# ${safeTitle}\n\n${body}`;
  if (new TextEncoder().encode(markdown).length > 60000)
    throw new Error("DOCUMENT_TOO_LARGE");
  const identifier = crypto.randomUUID();
  const key = access === "personal" ? undefined : generateSecretKey();
  const room = key ? getPublicKey(key) : undefined;
  const conversationKey = key
    ? nip44.getConversationKey(key, room!)
    : undefined;
  const content = conversationKey
    ? nip44.encrypt(markdown, conversationKey)
    : await signer.nip44Encrypt(pubkey, markdown);
  const created_at = Math.floor(Date.now() / 1000);
  const signed = await buildAndSign(
    {
      kind: 33457,
      pubkey,
      created_at,
      tags: [
        ["d", identifier],
        ...(access === "edit" && room ? [["a", room]] : []),
      ],
      content,
    },
    signer,
  );
  const records = [signed];
  if (key && conversationKey) {
    const root = `33457:${pubkey}:${identifier}`;
    const viewKey = bytesToHex(key);
    const tags = [["d", root]];
    let metadata: string;
    if (access === "edit") {
      // Tags are public. Only the owner can unwrap this copy of the key.
      tags.push([
        OWNER_VIEW_KEY_TAG,
        await signer.nip44Encrypt(pubkey, viewKey),
      ]);
      const roster = {
        v: 2,
        mode: "open",
        title: safeTitle,
        tags: [],
        members: [],
      };
      metadata = nip44.encrypt(JSON.stringify(roster), conversationKey);
    } else {
      metadata = await signer.nip44Encrypt(
        pubkey,
        JSON.stringify({ tags: [], viewKey }),
      );
    }
    records.push(
      await buildAndSign(
        { kind: 34579, pubkey, created_at, tags, content: metadata },
        signer,
      ),
    );
  }
  // Finish every signer prompt before publishing any of the records.
  const results = await Promise.all(
    records.map((record) => publishSignedEvent(record)),
  );
  const relays = results[0].relayResults
    .filter((r) => r.status === "accepted")
    .map((r) => r.relay);
  return {
    document: {
      naddr: nip19.naddrEncode({ kind: 33457, pubkey, identifier, relays }),
      title: safeTitle,
      ...(key ? { viewKey: bytesToHex(key) } : {}),
    } satisfies IDocumentAttachment,
    queued: results.some(
      (result) => !result.relayResults.some((r) => r.status === "accepted"),
    ),
  };
}
