import { RSVPStatus, type ICalendarEvent } from "../../../utils/types";

/** Reverse the event's guest mapping: guestPubkey → email. */
export function guestEmailByPubkey(
  event: ICalendarEvent,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const [email, pubkey] of Object.entries(event.guestPubkeys ?? {})) {
    map[pubkey.toLowerCase()] = email;
  }
  return map;
}

/**
 * Everyone the host expects to respond: invitees plus email guests, without
 * the host. Same people as the participants list.
 */
export function eventGuests(event: ICalendarEvent): string[] {
  const guests = new Set([
    ...event.participants,
    ...Object.values(event.guestPubkeys ?? {}),
  ]);
  guests.delete(event.user);
  return [...guests];
}

/** i18n id for a guest's RSVP status label (falls back to the "via email" tag). */
export function guestRsvpLabelId(status: RSVPStatus): string {
  switch (status) {
    case RSVPStatus.accepted:
      return "rsvp.yes";
    case RSVPStatus.declined:
      return "rsvp.no";
    case RSVPStatus.tentative:
      return "rsvp.maybe";
    default:
      return "emailGuest.viaEmail";
  }
}
