import {
  FormstrSDK,
  type FormResponse,
  type MyFormSummary,
} from "@formstr/sdk";
import { signerManager } from "../common/signer";
import { useRelayStore } from "../stores/relays";
import { getFormCoordinate } from "./formLink";
import { toFormsSigner } from "./toFormsSigner";
import type { IFormAttachment } from "./types";

const formRequestCache = new Map<string, Promise<unknown>>();

function getAttachmentCacheKey(attachment: IFormAttachment) {
  return `${attachment.naddr}::${attachment.viewKey ?? ""}`;
}

export function fetchAttachedForm<T>(
  attachment: IFormAttachment,
  sdk: FormstrSDK = new FormstrSDK(),
): Promise<T> {
  return (
    attachment.viewKey
      ? sdk.fetchFormWithViewKey(attachment.naddr, attachment.viewKey)
      : sdk.fetchForm(attachment.naddr)
  ) as Promise<T>;
}

export function fetchAttachedFormCached<T>(
  attachment: IFormAttachment,
): Promise<T> {
  const cacheKey = getAttachmentCacheKey(attachment);
  const cachedRequest = formRequestCache.get(cacheKey);
  if (cachedRequest) {
    return cachedRequest as Promise<T>;
  }

  const request = fetchAttachedForm<T>(attachment).catch((error) => {
    formRequestCache.delete(cacheKey);
    throw error;
  });

  formRequestCache.set(cacheKey, request);
  return request;
}

/**
 * Fetches a form's responses, keeping only each person's latest one (as
 * Formstr does). Encrypted answers are decrypted when `nkeys` holds the
 * form's signing key; otherwise their `responses` are null.
 */
export async function fetchLatestFormResponses(
  naddr: string,
  nkeys?: string,
): Promise<FormResponse[]> {
  // The SDK returns responses newest first.
  const responses = await new FormstrSDK().fetchResponses(naddr, nkeys);
  const seen = new Set<string>();
  return responses.filter((response) => {
    if (seen.has(response.pubkey)) return false;
    seen.add(response.pubkey);
    return true;
  });
}

const myFormsCache = new Map<string, Promise<MyFormSummary[]>>();

// Cached per account for the session: reading the list decrypts it with the
// signer, which can prompt the user on remote signers.
function fetchMyFormsCached(pubkey: string): Promise<MyFormSummary[]> {
  const cached = myFormsCache.get(pubkey);
  if (cached) return cached;

  const request = signerManager
    .getSigner()
    .then((signer) =>
      new FormstrSDK().fetchMyForms(
        toFormsSigner(signer),
        useRelayStore.getState().relays,
      ),
    );
  myFormsCache.set(pubkey, request);
  // An empty list can mean the relays didn't answer, so don't keep it.
  const evict = () => myFormsCache.delete(pubkey);
  request.then((forms) => {
    if (!forms.length) evict();
  }, evict);
  return request;
}

/**
 * Returns the nkeys (signing key) of a form from the user's own Formstr
 * forms list, or undefined when the form isn't theirs. The key is only
 * used in memory and is never stored on the event.
 */
export async function fetchOwnFormNkeys(
  naddr: string,
  pubkey: string,
): Promise<string | undefined> {
  const coordinate = getFormCoordinate(naddr);
  if (!coordinate) return undefined;
  const forms = await fetchMyFormsCached(pubkey);
  return forms.find((form) => getFormCoordinate(form.naddr) === coordinate)
    ?.nkeys;
}
