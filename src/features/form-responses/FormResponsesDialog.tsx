import { useEffect, useState, type ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import type { FormResponse, NormalizedForm } from "@formstr/sdk";
import dayjs from "dayjs";
import { useIntl } from "react-intl";
import { useFormResponses } from "../../hooks/useFormResponses";
import type { RSVPRecord } from "../../nostr/rsvp";
import { fetchAttachedFormCached } from "../../utils/formAttachment";
import { buildFormstrResponsesUrl } from "../../utils/formLink";
import { buildResponseRows } from "../../utils/formResponseRows";
import type { IFormAttachment } from "../../utils/types";
import { PersonLabel } from "./components/PersonLabel";
import { ResponseDetail } from "./components/ResponseDetail";
import { ResponsesList, type ResponderRow } from "./components/ResponsesList";

type Props = {
  attachment: IFormAttachment;
  /** The people expected to respond, in display order. */
  guests: string[];
  /** Email guests' one-time pubkey (lowercase) → email. */
  guestEmails?: Record<string, string>;
  rsvps?: Record<string, RSVPRecord>;
  /** Shows only this person, opening on their answers. */
  focusPubkey?: string;
  onClose: () => void;
};

/** The host's view of who filled an attached form, and their answers. */
export function FormResponsesDialog({
  attachment,
  guests,
  guestEmails,
  rsvps,
  focusPubkey,
  onClose,
}: Props) {
  const intl = useIntl();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));
  const { naddr, viewKey } = attachment;
  const { state, retry } = useFormResponses(naddr, true);
  const [form, setForm] = useState<NormalizedForm | null>(null);
  const [selected, setSelected] = useState(focusPubkey ?? null);

  // Question labels; without them answers still show under generic labels.
  useEffect(() => {
    let cancelled = false;
    fetchAttachedFormCached<NormalizedForm>({ naddr, viewKey })
      .catch(() => null)
      .then((fetched) => {
        if (!cancelled) setForm(fetched);
      });
    return () => {
      cancelled = true;
    };
  }, [naddr, viewKey]);

  const submittedAt = (response: FormResponse) =>
    intl.formatMessage(
      { id: "formResponses.submittedAt" },
      { date: dayjs(response.createdAt * 1000).format("YYYY-MM-DD HH:mm") },
    );
  const renderPerson = (pubkey: string) => (
    <PersonLabel
      pubkey={pubkey}
      email={guestEmails?.[pubkey.toLowerCase()]}
      rsvp={rsvps?.[pubkey]?.status}
    />
  );

  let body: ReactNode;
  if (state.status === "loading") {
    body = (
      <Box display="flex" justifyContent="center" py={6}>
        <CircularProgress />
      </Box>
    );
  } else if (state.status === "error") {
    body = (
      <Stack spacing={2} alignItems="flex-start">
        <Alert severity="error" sx={{ alignSelf: "stretch" }}>
          {intl.formatMessage({ id: "formResponses.loadError" })}
        </Alert>
        <Button variant="outlined" onClick={retry}>
          {intl.formatMessage({ id: "form.retry" })}
        </Button>
      </Stack>
    );
  } else {
    const byPubkey = new Map(state.responses.map((r) => [r.pubkey, r]));
    const people = focusPubkey ? [focusPubkey] : guests;
    const isPerson = new Set(people);
    const responded = people.flatMap((p) => byPubkey.get(p) ?? []);
    const others = focusPubkey
      ? []
      : state.responses.filter((r) => !isPerson.has(r.pubkey));
    // Previous / next walk the readable responses in list order.
    const readable = [...responded, ...others].filter((r) => r.responses);
    const current = readable.find((r) => r.pubkey === selected);
    const toRow = (response: FormResponse): ResponderRow => ({
      pubkey: response.pubkey,
      secondary: submittedAt(response),
      onOpen: response.responses
        ? () => setSelected(response.pubkey)
        : undefined,
    });

    if (current?.responses) {
      const index = readable.indexOf(current);
      body = (
        <ResponseDetail
          person={renderPerson(current.pubkey)}
          submittedAt={submittedAt(current)}
          rows={buildResponseRows(
            current.responses,
            form,
            intl.formatMessage({ id: "form.noAnswer" }),
            intl.formatMessage({ id: "form.unknownQuestion" }),
          )}
          nav={
            focusPubkey
              ? undefined
              : {
                  index,
                  total: readable.length,
                  onBack: () => setSelected(null),
                  onMove: (delta) =>
                    setSelected(readable[index + delta].pubkey),
                }
          }
        />
      );
    } else {
      body = (
        <ResponsesList
          guestCount={focusPubkey ? undefined : guests.length}
          responded={responded.map(toRow)}
          waiting={people
            .filter((p) => !byPubkey.has(p))
            .map((pubkey) => ({
              pubkey,
              secondary: intl.formatMessage({
                id: "formResponses.notFilled",
              }),
            }))}
          others={others.map(toRow)}
          locked={readable.length < responded.length + others.length}
          renderPerson={renderPerson}
        />
      );
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      fullScreen={isMobile}
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle
        sx={{
          pr: 6,
          pt: isMobile ? "calc(16px + var(--safe-area-top))" : 2,
          position: "relative",
        }}
      >
        {form?.name || intl.formatMessage({ id: "formResponses.title" })}
        <IconButton
          aria-label="close"
          onClick={onClose}
          sx={{
            position: "absolute",
            right: 8,
            top: isMobile ? "calc(8px + var(--safe-area-top))" : 8,
          }}
        >
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ px: { xs: 2, sm: 3 }, py: 2.5 }}>
        {body}
      </DialogContent>
      {state.status === "ready" && state.nkeys && (
        <DialogActions
          sx={{ justifyContent: "flex-start", px: { xs: 2, sm: 3 } }}
        >
          <Button
            endIcon={<OpenInNewIcon fontSize="inherit" />}
            href={buildFormstrResponsesUrl(naddr, state.nkeys)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {intl.formatMessage({ id: "formResponses.openInFormstr" })}
          </Button>
        </DialogActions>
      )}
    </Dialog>
  );
}
