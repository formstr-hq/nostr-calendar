import { useEffect, useState } from "react";
import type { ICalendarEvent } from "../utils/types";
import { useTimeBasedEvents } from "../stores/events";
import { useDeviceCalendars } from "../stores/deviceCalendars";
import { isDeviceEventStableId } from "../utils/deviceCalendarAdapter";
import {
  applyEventOccurrenceRange,
  getEventOccurrenceRangeFromQuery,
} from "../utils/eventOccurrence";

/** How long to keep waiting for a Nostr event that isn't cached yet. */
const NOSTR_GRACE_MS = 8000;

export type LocalEventState =
  | { status: "loading" }
  | { status: "found"; event: ICalendarEvent }
  | { status: "notFound" };

/**
 * Resolves an event that is already on this device, by local id:
 * - `device:<calendar>:<event>` stable ids → the OS calendar (any occurrence
 *   of a recurring event; `occurrenceStart` picks the tapped one);
 * - anything else → a Nostr event in the local events store, by d-tag.
 * Used by the event page that home-screen widget taps open.
 */
export function useLocalEvent(
  eventId: string | undefined,
  occurrenceStartParam: string | null,
): LocalEventState {
  const isDevice = !!eventId && isDeviceEventStableId(eventId);
  const nostrEvent = useTimeBasedEvents((s) =>
    !isDevice && eventId ? s.eventById[eventId] : undefined,
  );
  const nostrCacheLoaded = useTimeBasedEvents((s) => s.isCacheLoaded);
  const findDeviceEvent = useDeviceCalendars((s) => s.findDeviceEvent);

  const [deviceState, setDeviceState] = useState<LocalEventState>({
    status: "loading",
  });
  const [graceOver, setGraceOver] = useState(false);

  useEffect(() => {
    if (!eventId || !isDevice) return;
    let cancelled = false;
    const nearMs = Number(occurrenceStartParam) || undefined;
    void findDeviceEvent(eventId, nearMs).then((event) => {
      if (cancelled) return;
      setDeviceState(
        event ? { status: "found", event } : { status: "notFound" },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [eventId, isDevice, occurrenceStartParam, findDeviceEvent]);

  useEffect(() => {
    setGraceOver(false);
    const timer = setTimeout(() => setGraceOver(true), NOSTR_GRACE_MS);
    return () => clearTimeout(timer);
  }, [eventId]);

  if (!eventId) return { status: "notFound" };
  if (isDevice) return deviceState;

  if (nostrEvent) {
    const range = getEventOccurrenceRangeFromQuery(
      occurrenceStartParam,
      null,
      nostrEvent,
    );
    return {
      status: "found",
      event: applyEventOccurrenceRange(nostrEvent, range),
    };
  }
  // Cached events load asynchronously on startup and private events stream
  // in from relays after that, so give a cold start a moment before giving up.
  return nostrCacheLoaded && graceOver
    ? { status: "notFound" }
    : { status: "loading" };
}
