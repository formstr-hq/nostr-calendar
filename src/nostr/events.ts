import { documentTags } from "../utils/documentLink";
import {
  Event,
  generateSecretKey,
  UnsignedEvent,
  nip19,
  Filter,
} from "nostr-tools";
import { v4 as uuid } from "uuid";
import { dataLayer, type ObserveHandle } from "@formstr/local-relay";
import type { ICalendarEvent } from "../stores/events";
import { getPersistedCalendarEventId } from "../utils/calendarEventIdentity";
import {
  getUserPublicKey,
  selfEncrypt,
  selfDecrypt,
  getTagValue,
  wrapEvent,
  unwrapEvent,
  buildSelfSignedDeletion,
} from "./crypto";
import { fetchUserProfile } from "./profiles";
import {
  AddressPointer,
  NAddr,
  NSec,
  decode,
  naddrEncode,
} from "nostr-tools/nip19";
import { EventKinds } from "./kinds";
import { defaultRelays, getRelays } from "../common/relayConfig";
import { PUBLIC_APP_BASE_URL } from "../utils/platform";
import { useCalendarLists } from "../stores/calendarLists";
import { buildEventRef } from "../utils/calendarListTypes";
import { createLogger } from "../utils/logger";
import {
  buildAndSign,
  publishSignedEvent,
  nextCreatedAt,
  makeDTag,
} from "./core";
import { fetchLatest } from "./fetch";
import { fetchRelayList, fetchRelayLists } from "./relays";

const logger = createLogger("NOSTR_CORE");

function getSenderDisplayName(profileEvent: Event | null, pubkey: string) {
  if (profileEvent) {
    try {
      const profile = JSON.parse(profileEvent.content);
      const name = profile.display_name || profile.name;
      if (name) return name as string;
    } catch {
      // Malformed profile content — fall through to the pubkey fallback.
    }
  }
  return nip19.npubEncode(pubkey).slice(0, 12);
}

function buildInvitationMessage(
  senderName: string,
  title: string,
  calendarEventUrl: string,
) {
  return `${senderName} has invited you to an event: ${title}. View more details and add it to your calendar here: ${calendarEventUrl}`;
}

export function buildPrivateCalendarEventUrl({
  kind,
  pubkey,
  dTag,
  viewKey,
  relayHint,
}: {
  kind: number;
  pubkey: string;
  dTag: string;
  viewKey: string;
  relayHint: string;
}) {
  const naddr = encodeNAddr(
    { kind, pubkey, identifier: dTag },
    relayHint ? [relayHint] : undefined,
  );
  return `${PUBLIC_APP_BASE_URL}/event/${naddr}?viewKey=${encodeURIComponent(viewKey)}`;
}

/**
 * Publishes a private calendar event and sends gift-wrap invitations to participants.
 *
 * Flow:
 * 1. Generate a view secret key for encrypting the event content
 * 2. Encrypt event data with NIP-44 using the view key
 * 3. Sign and publish the encrypted event to relays
 * 4. Create gift-wrap invitations (NIP-59) for each participant
 * 5. Add the event reference to the user's selected calendar list
 *
 * The event reference includes the viewKey so it can be decrypted later
 * when loading events from the calendar list.
 */
async function preparePrivateCalendarEvent(
  event: ICalendarEvent,
  dTag: string,
  viewSecretKey: Uint8Array,
  previousCreatedAtSecs = 0,
  userPubKeyParam?: string,
) {
  const eventKind = EventKinds.PrivateCalendarEvent;
  const eventData: (string | number)[][] = [
    ["title", event.title],
    ["description", event.description],
    ["start", event.begin / 1000],
    ["end", event.end / 1000],
    ["image", event.image ?? ""],
    ["d", dTag],
  ];
  if (event.repeat?.rrule) {
    eventData.push(["L", "rrule"]);
    eventData.push(["l", event.repeat.rrule]);
  }
  if (event.notificationPreference) {
    eventData.push(["notification", event.notificationPreference]);
  }

  eventData.push(...documentTags(event.documents, true));

  event.forms?.forEach((form) => {
    if (!form?.naddr) return;
    // viewKey is the form's read-only NIP-44 decryption key. We deliberately
    // never persist a Formstr `responseKey` (admin/edit secret) on a calendar
    // event — doing so would grant every recipient write access to the form.
    if (form.viewKey) {
      eventData.push(["form", form.naddr, form.viewKey]);
    } else {
      eventData.push(["form", form.naddr]);
    }
  });

  event.location.forEach((loc) => {
    eventData.push(["location", loc]);
  });

  event.guestEmails?.forEach((email) => {
    if (!email) return;
    // For private events the guest's one-time RSVP pubkey rides as the third
    // element of the same tag, inside the encrypted content. Never the nsec —
    // every participant can decrypt this content.
    const guestPubkey = event.guestPubkeys?.[email.toLowerCase()];
    if (guestPubkey) {
      eventData.push(["guest_email", email, guestPubkey]);
    } else {
      eventData.push(["guest_email", email]);
    }
  });

  const userPublicKey = userPubKeyParam || (await getUserPublicKey());
  eventData.push(["p", userPublicKey]);
  event.participants.forEach((participant) => {
    eventData.push(["p", participant]);
  });

  const eventContent = selfEncrypt(viewSecretKey, eventData);

  const signedEvent = await buildAndSign({
    pubkey: userPublicKey,
    created_at: nextCreatedAt(previousCreatedAtSecs),
    kind: eventKind,
    content: eventContent,
    tags: [["d", dTag]],
  });

  return {
    signedEvent,
    viewSecretKey,
    eventKind,
    dTag,
    userPublicKey,
  };
}

export async function publishPrivateCalendarEvent(
  event: ICalendarEvent,
  {
    onAcceptedRelays,
    onRelayComplete,
    onInviteRelayComplete,
    existingDTag,
    existingViewKey,
    invitationGiftWrapTags = [],
    userPublicKey: userPublicKeyParam,
    timeoutMs,
  }: {
    onAcceptedRelays?: (url: string) => void;
    onRelayComplete?: (url: string, success: boolean) => void;
    /** Relay outcomes for the gift-wrap invitations, reported separately from
     * the main event publish above (`onRelayComplete`). */
    onInviteRelayComplete?: (url: string, success: boolean) => void;
    /** Optional pre-generated d-tag (e.g. from a booking request) */
    existingDTag?: string;
    /** Optional nsec view key provided by the booker — reuse instead of generating a new one */
    existingViewKey?: string;
    /** Optional public tags to place on the invitation gift wraps. */
    invitationGiftWrapTags?: string[][];
    /** Optional user public key to avoid re-fetching */
    userPublicKey?: string;
    /** Optional publish timeout in ms */
    timeoutMs?: number;
  },
) {
  const viewSecretKey = existingViewKey
    ? (nip19.decode(existingViewKey as `nsec1${string}`).data as Uint8Array)
    : generateSecretKey();
  const dTag =
    existingDTag ||
    getPersistedCalendarEventId(event.id) ||
    makeDTag(`${JSON.stringify(event)}-${Date.now()}`);
  const { signedEvent, eventKind, userPublicKey } =
    await preparePrivateCalendarEvent(
      event,
      dTag,
      viewSecretKey,
      0,
      userPublicKeyParam,
    );

  // Capture which relay accepts the event to use as a hint in invitations
  // and the creator's calendar list entry, so recipients can fetch from there.
  let publishedRelayHint = "";
  await publishSignedEvent(signedEvent, {
    onAcceptedRelays: (url) => {
      if (!publishedRelayHint) publishedRelayHint = url;
      onAcceptedRelays?.(url);
    },
    onRelayComplete,
    timeoutMs,
  });

  // Gift-wrap the event keys to each participant (including the creator).
  // Only query profiles and relay lists if there are actual participants.
  const targetPubKeys = Array.from(new Set([...event.participants]));
  let giftWraps: { giftWrap: Event; participant: string }[] = [];

  if (targetPubKeys.length > 0) {
    const [userProfile] = await Promise.all([
      fetchUserProfile(userPublicKey),
      fetchRelayLists(targetPubKeys),
    ]);
    const senderName = getSenderDisplayName(userProfile, userPublicKey);
    const invitationMessage = buildInvitationMessage(
      senderName,
      event.title,
      buildPrivateCalendarEventUrl({
        kind: eventKind,
        pubkey: signedEvent.pubkey,
        dTag,
        viewKey: nip19.nsecEncode(viewSecretKey),
        relayHint:
          publishedRelayHint || getRelays()[0] || defaultRelays[0] || "",
      }),
    );
    giftWraps = await Promise.all(
      targetPubKeys.map(async (participant) => {
        const giftWrapEvent = await wrapEvent(
          (signingNsec) => ({
            pubkey: userPublicKey,
            created_at: Math.floor(Date.now() / 1000),
            kind: EventKinds.Rumor,
            content: invitationMessage,
            tags: [
              ["p", participant],
              [
                "a",
                `${eventKind}:${signedEvent.pubkey}:${dTag}`,
                publishedRelayHint || getRelays()[0] || defaultRelays[0] || "",
              ],
              ["viewKey", nip19.nsecEncode(viewSecretKey)],
              ["signing_nsec", signingNsec],
            ],
          }),
          participant,
          EventKinds.CalendarEventGiftWrap,
          [
            ...invitationGiftWrapTags,
            ["k", EventKinds.CalendarEventOuterGiftWrap.toString()],
          ],
        );
        return { giftWrap: giftWrapEvent, participant };
      }),
    );
    await Promise.all(
      giftWraps.map(({ giftWrap: gw }) =>
        publishSignedEvent(gw, {
          onRelayComplete: onInviteRelayComplete,
          timeoutMs,
        }),
      ),
    );
  }

  // Add the event reference to the creator's calendar list.
  // The ref includes the viewKey and relay hint so the event can be
  // decrypted and fetched from the correct relay later.
  const eventRef = buildEventRef({
    kind: eventKind,
    authorPubkey: userPublicKey,
    eventDTag: dTag,
    relayUrl: publishedRelayHint || getRelays()[0] || defaultRelays[0] || "",
    viewKey: nip19.nsecEncode(viewSecretKey),
  });

  return {
    eventRef,
    authorPubkey: userPublicKey,
    calendarEvent: signedEvent,
    giftWraps: giftWraps.map(({ giftWrap: gw }) => gw),
    dTag,
    viewKey: nip19.nsecEncode(viewSecretKey),
  };
}

export async function editPrivateCalendarEvent(
  event: ICalendarEvent,
  calendarId: string,
  previousParticipants: string[],
  onAcceptedRelays?: (url: string) => void,
  onRelayComplete?: (url: string, success: boolean) => void,
  onInviteRelayComplete?: (url: string, success: boolean) => void,
  onCalendarRelayComplete?: (url: string, success: boolean) => void,
) {
  const dTag = event.id;
  const viewSecretKey = nip19.decode(event.viewKey as NSec).data;
  // ICalendarEvent.createdAt is seconds when parsed from a relay event but
  // milliseconds for locally constructed drafts — only trust second-scale
  // values as the previous version's timestamp.
  const previousCreatedAtSecs =
    event.createdAt && event.createdAt < 1e12 ? event.createdAt : 0;
  const { signedEvent, eventKind, userPublicKey } =
    await preparePrivateCalendarEvent(
      event,
      dTag,
      viewSecretKey,
      previousCreatedAtSecs,
    );

  let publishedRelayHint = "";
  await publishSignedEvent(signedEvent, {
    onAcceptedRelays: (url) => {
      if (!publishedRelayHint) publishedRelayHint = url;
      onAcceptedRelays?.(url);
    },
    onRelayComplete,
  });

  // Send gift wraps to participants that weren't in the previous version.
  // Warm the worker's outbox cache first so the p-tagged wraps route to the
  // recipients' own relays.
  const previousSet = new Set(previousParticipants);
  const newParticipants = event.participants.filter((p) => !previousSet.has(p));
  let newInvitationGiftWraps: Event[] = [];
  if (newParticipants.length > 0) {
    const [userProfile] = await Promise.all([
      fetchUserProfile(userPublicKey),
      fetchRelayLists(newParticipants),
    ]);
    const senderName = getSenderDisplayName(userProfile, userPublicKey);
    const invitationMessage = buildInvitationMessage(
      senderName,
      event.title,
      buildPrivateCalendarEventUrl({
        kind: eventKind,
        pubkey: signedEvent.pubkey,
        dTag,
        viewKey: nip19.nsecEncode(viewSecretKey),
        relayHint:
          publishedRelayHint || getRelays()[0] || defaultRelays[0] || "",
      }),
    );
    const giftWraps = await Promise.all(
      newParticipants.map(async (participant) => {
        const giftWrapEvent = await wrapEvent(
          (signingNsec) => ({
            pubkey: userPublicKey,
            created_at: Math.floor(Date.now() / 1000),
            kind: EventKinds.Rumor,
            content: invitationMessage,
            tags: [
              ["p", participant],
              [
                "a",
                `${eventKind}:${userPublicKey}:${dTag}`,
                publishedRelayHint || getRelays()[0] || defaultRelays[0] || "",
              ],
              ["viewKey", nip19.nsecEncode(viewSecretKey)],
              ["signing_nsec", signingNsec],
            ],
          }),
          participant,
          EventKinds.CalendarEventGiftWrap,
          [["k", EventKinds.CalendarEventOuterGiftWrap.toString()]],
        );
        return { giftWrap: giftWrapEvent, participant };
      }),
    );
    newInvitationGiftWraps = giftWraps.map(({ giftWrap: gw }) => gw);
    await Promise.all(
      newInvitationGiftWraps.map((gw) =>
        publishSignedEvent(gw, { onRelayComplete: onInviteRelayComplete }),
      ),
    );
  }

  const eventCoordinate = `${eventKind}:${userPublicKey}:${dTag}`;
  // Preserve the relay hint from the existing event so the updated ref still
  // points to the relay where the event lives.  Without this the relay URL is
  // dropped on every edit, making subsequent fetches miss the event.
  const eventRef = buildEventRef({
    kind: eventKind,
    authorPubkey: userPublicKey,
    eventDTag: dTag,
    relayUrl: event.relayHint ?? "",
    viewKey: nip19.nsecEncode(viewSecretKey),
  });

  await useCalendarLists
    .getState()
    .moveEventToCalendar(calendarId, eventCoordinate, eventRef, {
      onRelayComplete: onCalendarRelayComplete,
    });

  return {
    // Carry the published timestamp forward so a follow-up edit of this
    // in-memory event keeps the monotonic created_at chain.
    event: { ...event, createdAt: signedEvent.created_at },
    calendarId,
    signedEvent,
    giftWraps: newInvitationGiftWraps,
  };
}

export async function getDetailsFromGiftWrap(giftWrapEvent: Event) {
  const rumor = await unwrapEvent(giftWrapEvent);
  const aTag = rumor.tags.find((tag) => tag[0] === "a");
  if (!aTag) {
    console.log(rumor);
    throw new Error("invalid rumor. a tag not found");
  }
  const eventId = aTag[1].split(":")[2]; // Extract event id from the tag
  const authorPubkey = aTag[1].split(":")[1]; // Extract author pubkey from the tag
  const kind = Number(aTag[1].split(":")[0]); // Extract kind from the tag
  const relayHint = aTag[2] || ""; // Relay hint indicating where the main event is published
  const viewKey = getTagValue(rumor.tags, "viewKey");
  if (!viewKey) {
    throw new Error("invalid rumor: viewKey not found");
  }
  // Present on invitations sent after the NIP-17 rumor switch; absent on
  // older still-pending invitations decrypted from before that change.
  const signingNsec = getTagValue(rumor.tags, "signing_nsec") || undefined;
  return {
    eventId,
    viewKey,
    authorPubkey,
    kind,
    relayHint,
    createdAt: rumor.created_at,
    message: rumor.content || undefined,
    signingNsec,
  };
}

/**
 * Deletes a gift wrap on behalf of its recipient via NIP-09, using the
 * ephemeral signing key the sender embedded in the (encrypted) rumor —
 * see the `signing_nsec` tag added in `getDetailsFromGiftWrap`. Older
 * invitations sent before that change have no `signingNsec`; callers publish
 * a signer-authored NIP-09 deletion request as a local tombstone fallback.
 */
export async function deleteGiftWrapAsRecipient(
  giftWrapId: string,
  signingNsec: string,
): Promise<void> {
  const secretKey = nip19.decode(signingNsec as NSec).data;
  const deletion = buildSelfSignedDeletion(secretKey, [giftWrapId]);
  await publishSignedEvent(deletion);
}

/**
 * Observes gift-wrapped calendar event invitations.
 * Each gift wrap contains an encrypted rumor with the event ID and view key.
 *
 * @param limit - Maximum number of gift wraps to fetch (for "last N" queries)
 */
export const fetchCalendarGiftWraps = (
  {
    participants,
    since,
    until,
    limit,
  }: { participants: string[]; since?: number; until?: number; limit?: number },
  onEvent: (event: {
    eventId: string;
    viewKey: string;
    authorPubkey: string;
    kind: number;
    relayHint: string;
    originalInvitationId: string;
    createdAt: number;
    message?: string;
    signingNsec?: string;
  }) => void,
  onEose: () => void,
): ObserveHandle => {
  const filter: Filter = {
    kinds: [EventKinds.CalendarEventGiftWrap],
    "#p": participants,
    // New kind-1059 gift wraps can carry unrelated NIP-17 traffic. The
    // public classifier tag makes this subscription calendar-specific.
    "#k": [EventKinds.CalendarEventOuterGiftWrap.toString()],
    ...(since && { since }),
    ...(until && { until }),
    ...(limit && { limit }),
  };
  const legacyFilter: Filter = {
    kinds: [EventKinds.CalendarEventOuterGiftWrap],
    "#p": participants,
    ...(since && { since }),
    ...(until && { until }),
    ...(limit && { limit }),
  };

  // Keep receiving the old custom wraps while all new writes use NIP-59's
  // standard outer kind. The two filters deliberately cannot be merged: old
  // wraps do not have the classifier tag.
  return dataLayer.observe([filter, legacyFilter], {
    onEvent: async (event: Event) => {
      try {
        const unWrappedEvent = await getDetailsFromGiftWrap(event);
        onEvent({ ...unWrappedEvent, originalInvitationId: event.id });
      } catch (error) {
        console.error("Failed to unwrap gift wrap:", error);
      }
    },
    onEose,
  });
};

export function viewPrivateEvent(calendarEvent: Event, viewKey: string) {
  const viewPrivateKey = nip19.decode(viewKey as NSec).data;
  try {
    const decryptedTags = selfDecrypt<string[][]>(
      viewPrivateKey,
      calendarEvent.content,
    );

    return {
      ...calendarEvent,
      tags: decryptedTags,
    }; // Return the decrypted event details
  } catch (error) {
    logger.error("Could not decrypt event", calendarEvent, viewKey, error);
  }
  return null;
}

/** Observes private calendar events by their d-tag IDs. */
export function fetchPrivateCalendarEvents(
  {
    eventIds,
    authors,
    kinds,
    since,
    until,
    relays,
  }: {
    kinds: number[];
    eventIds: string[];
    authors?: string[];
    since?: number;
    until?: number;
    relays?: string[];
  },
  onEvent: (event: Event) => void,
  onEose?: () => void,
): ObserveHandle {
  const filter: Filter = {
    kinds: kinds,
    "#d": eventIds,
    ...(authors && authors.length > 0 && { authors }),
    ...(since && { since }),
    ...(until && { until }),
  };

  return dataLayer.observe(
    [filter],
    {
      onEvent: (event: Event) => {
        onEvent(event);
      },
      onEose,
    },
    { relays },
  );
}

export const fetchCalendarEvents = (
  { since, until }: { since?: number; until?: number },
  onEvent: (event: Event) => void,
): ObserveHandle => {
  const filter: Filter = {
    kinds: [EventKinds.PublicCalendarEvent],
    ...(since && { since }),
    ...(until && { until }),
  };

  return dataLayer.observe([filter], {
    onEvent: (event: Event) => {
      onEvent(event);
    },
  });
};

export const publishPublicCalendarEvent = async (
  event: ICalendarEvent,
  onAcceptedRelays?: (url: string) => void,
  onRelayComplete?: (url: string, success: boolean) => void,
) => {
  const pubKey = await getUserPublicKey();
  const id = getPersistedCalendarEventId(event.id) ?? uuid();
  const tags = [
    ...documentTags(event.documents, false),
    ["title", event.title],
    ["d", id],
    ["start", String(Math.floor(event.begin / 1000))],
    ["end", String(Math.floor(event.end / 1000))],
  ];
  if (event.image) {
    tags.push(["image", event.image]);
  }

  if (event.location.length > 0) {
    event.location.map((location) => {
      tags.push(["location", location]);
    });
  }

  if (event.participants.length > 0) {
    event.participants.forEach((participant) => {
      tags.push(["p", participant]);
    });
  }

  // Email guests are public on a public event (the whole event is public).
  event.guestEmails?.forEach((email) => {
    if (email) tags.push(["guest_email", email]);
  });

  const unsigned: UnsignedEvent = {
    kind: EventKinds.PublicCalendarEvent,
    pubkey: pubKey,
    tags: tags,
    content: event.description,
    created_at: Math.floor(Date.now() / 1000),
  };
  const fullEvent = await buildAndSign(unsigned);
  const result = await publishSignedEvent(fullEvent, {
    onAcceptedRelays,
    onRelayComplete,
  });

  return { result, id, pubKey, signedEvent: fullEvent };
};

/**
 * Publishes a NIP-09 deletion event (kind 5) to request deletion of events.
 */
export async function publishDeletionEvent({
  kinds,
  coordinates = [],
  eventIds = [],
  reason = "",
  onRelayComplete,
}: {
  kinds: number[];
  coordinates?: string[];
  eventIds?: string[];
  reason?: string;
  onRelayComplete?: (url: string, success: boolean) => void;
}) {
  const userPublicKey = await getUserPublicKey();
  const tags: string[][] = [];

  for (const id of eventIds) {
    tags.push(["e", id]);
  }
  for (const coord of coordinates) {
    tags.push(["a", coord]);
  }
  for (const kind of kinds) {
    tags.push(["k", kind.toString()]);
  }

  const signedEvent = await buildAndSign({
    pubkey: userPublicKey,
    created_at: Math.floor(Date.now() / 1000),
    kind: EventKinds.DeletionEvent,
    content: reason,
    tags,
  });

  await publishSignedEvent(signedEvent, { onRelayComplete });

  return signedEvent;
}

export const encodeNAddr = (
  address: Omit<AddressPointer, "relays">,
  relays?: string[],
) => {
  return naddrEncode({ ...address, relays: relays ?? defaultRelays });
};

export const fetchCalendarEvent = async (
  naddr: NAddr,
): Promise<{ event: Event; relayHint: string }> => {
  const { data } = decode(naddr as NAddr);
  let relays = data.relays ?? [];
  try {
    // Warming the author's relay list also teaches the worker their outbox.
    relays = [...relays, ...(await fetchRelayList(data.pubkey, relays))];
  } catch {
    // Hints only — the user relays may already carry the event.
  }
  // No `limit`: local-relay 0.4.2's outbox fetch drops tag filters from the
  // wire REQ, so a limit would cap to the author's newest events rather than
  // this d-tag. The interest itself still matches by #d.
  const filter: Filter = {
    "#d": [data.identifier],
    kinds: [data.kind],
    authors: [data.pubkey],
  };

  const event = await fetchLatest([filter], { relays });
  if (!event) {
    throw new Error("EVENT_NOT_FOUND");
  }
  return { event, relayHint: data.relays?.[0] ?? "" };
};
