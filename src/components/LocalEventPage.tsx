import { useParams, useSearchParams } from "react-router";
import { Alert, Box, CircularProgress } from "@mui/material";
import { useIntl } from "react-intl";
import { CalendarEventView } from "./CalendarEvent";
import { useLocalEvent } from "../hooks/useLocalEvent";
import { OCCURRENCE_START_PARAM } from "../utils/eventOccurrence";

/**
 * Full event details page for an event already on this device — a Nostr
 * event from the local store or an OS-calendar event — looked up by local id.
 * Home-screen widget taps land here; renders the same view as the
 * shared-link event page (`ViewEventPage`).
 */
export const LocalEventPage = () => {
  const intl = useIntl();
  const { eventId } = useParams<{ eventId: string }>();
  const [queryParams] = useSearchParams();
  const state = useLocalEvent(eventId, queryParams.get(OCCURRENCE_START_PARAM));

  return (
    <Box sx={{ width: "100%", minHeight: "100%" }}>
      {state.status === "loading" && (
        <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
          <CircularProgress />
        </Box>
      )}
      {state.status === "notFound" && (
        <Box sx={{ display: "flex", justifyContent: "center", p: 3 }}>
          <Alert severity="info">
            {intl.formatMessage({ id: "event.eventNotFound" })}
          </Alert>
        </Box>
      )}
      {state.status === "found" && (
        <CalendarEventView event={state.event} display="page" />
      )}
    </Box>
  );
};
