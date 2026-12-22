import { useState } from "react";
import { Stack, Typography } from "@mui/material";
import { useIntl } from "react-intl";
import { ICalendarEvent, IFormAttachment } from "../../../utils/types";
import type { RSVPRecord } from "../../../nostr/rsvp";
import { useUser } from "../../../stores/user";
import { FormAttachmentRow } from "../../../components/FormAttachmentRow";
import { FormFillerDialog } from "../../../components/FormFillerDialog";
import { FormResponsesCard, FormResponsesDialog } from "../../form-responses";
import { guestEmailByPubkey } from "../lib/guestRsvp";

export function EventFormsSection({
  event,
  forms,
  rsvps,
}: {
  event: ICalendarEvent;
  forms: IFormAttachment[];
  rsvps: Record<string, RSVPRecord>;
}) {
  const intl = useIntl();
  const { user } = useUser();
  const [activeForm, setActiveForm] = useState<IFormAttachment | null>(null);

  if (forms.length === 0) return null;

  const isHost = !!user && user.pubkey === event.user;
  // Same people as the participants list: invitees plus email guests.
  const guests = [
    ...new Set([
      ...event.participants,
      ...Object.values(event.guestPubkeys ?? {}),
    ]),
  ].filter((pubkey) => pubkey !== event.user);

  return (
    <>
      <Typography variant="subtitle1">
        {intl.formatMessage({ id: "form.attachments" })}
      </Typography>
      <Stack spacing={1}>
        {forms.map((attachment) =>
          isHost ? (
            <FormResponsesCard
              key={attachment.naddr}
              attachment={attachment}
              guests={guests}
              onOpen={() => setActiveForm(attachment)}
            />
          ) : (
            <FormAttachmentRow
              key={attachment.naddr}
              attachment={attachment}
              eventAuthor={event.user}
              onFill={setActiveForm}
            />
          ),
        )}
      </Stack>
      {activeForm &&
        (isHost ? (
          <FormResponsesDialog
            attachment={activeForm}
            guests={guests}
            guestEmails={guestEmailByPubkey(event)}
            rsvps={rsvps}
            onClose={() => setActiveForm(null)}
          />
        ) : (
          <FormFillerDialog
            open
            attachment={activeForm}
            onClose={() => setActiveForm(null)}
            onSubmitted={() => setActiveForm(null)}
          />
        ))}
    </>
  );
}
