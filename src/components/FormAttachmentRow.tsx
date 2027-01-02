import { useState } from "react";
import { Box, Button, Typography } from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import { useIntl } from "react-intl";
import { useUser } from "../stores/user";
import { useAttachedFormTitle } from "../hooks/useAttachedFormTitle";
import { useFormSubmissionStatus } from "../hooks/useFormSubmissionStatus";
import { FormResponsesDialog } from "../features/form-responses";
import type { IFormAttachment } from "../utils/types";

type FormAttachmentRowProps = {
  attachment: IFormAttachment;
  eventAuthor?: string;
  onFill?: (attachment: IFormAttachment) => void;
  showSubmissionStatus?: boolean;
  /** Check a participant's response instead of the active user's response. */
  checkPubkey?: string;
  /** For the host: the event's guests, shown in the responses view. */
  guests?: string[];
  guestEmails?: Record<string, string>;
};

export function FormAttachmentRow({
  attachment,
  eventAuthor,
  onFill,
  showSubmissionStatus = !!onFill,
  checkPubkey,
  guests = [],
  guestEmails,
}: FormAttachmentRowProps) {
  const intl = useIntl();
  const { user } = useUser();
  const { title, fallbackLabel } = useAttachedFormTitle(attachment);
  const [responsesOpen, setResponsesOpen] = useState(false);
  const { status } = useFormSubmissionStatus(
    showSubmissionStatus ? attachment.naddr : undefined,
    checkPubkey ?? user?.pubkey,
  );
  const submitted = status.state === "submitted";
  const formResponseLoading = status.state === "loading";
  const hasEditAccess = !!user?.pubkey && eventAuthor === user.pubkey;

  return (
    <Box display="flex" alignItems="center" gap={1} flexWrap="wrap">
      {eventAuthor !== user?.pubkey && onFill && (
        <>
          {formResponseLoading ? (
            intl.formatMessage({
              id: "form.responsesLoading",
            })
          ) : (
            <Button
              variant={submitted ? "text" : "outlined"}
              size="small"
              onClick={() => onFill(attachment)}
              startIcon={
                submitted ? <CheckCircleIcon color="success" /> : undefined
              }
            >
              {intl.formatMessage({
                id: submitted ? "form.viewOrUpdate" : "form.fillOut",
              })}
            </Button>
          )}
        </>
      )}
      {showSubmissionStatus && submitted && !onFill && (
        <Typography
          data-testid="booking-form-submitted"
          variant="caption"
          color="success.main"
          sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}
        >
          <CheckCircleIcon fontSize="inherit" />
          Submitted
        </Typography>
      )}
      {hasEditAccess && (
        <Button
          variant="text"
          size="small"
          onClick={() => setResponsesOpen(true)}
        >
          {intl.formatMessage({ id: "formResponses.viewButton" })}
        </Button>
      )}
      <Typography
        variant="caption"
        color="text.secondary"
        sx={
          title
            ? { wordBreak: "break-word" }
            : {
                fontFamily: "monospace",
                wordBreak: "break-all",
              }
        }
      >
        {title ?? fallbackLabel}
      </Typography>
      {responsesOpen && (
        <FormResponsesDialog
          attachment={attachment}
          guests={checkPubkey ? [checkPubkey] : guests}
          guestEmails={guestEmails}
          focusPubkey={checkPubkey}
          onClose={() => setResponsesOpen(false)}
        />
      )}
    </Box>
  );
}
