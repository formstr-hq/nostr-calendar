import { Box, Button, IconButton, Stack, Typography } from "@mui/material";
import AssignmentOutlinedIcon from "@mui/icons-material/AssignmentOutlined";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { useIntl } from "react-intl";
import { AvatarStack } from "../../components/ui/AvatarStack";
import { useAttachedFormTitle } from "../../hooks/useAttachedFormTitle";
import { useFormResponses } from "../../hooks/useFormResponses";
import type { IFormAttachment } from "../../utils/types";

/**
 * The host's summary of one attached form: how many guests responded. On
 * phones the "View responses" button becomes a chevron.
 */
export function FormResponsesCard({
  attachment,
  guests,
  refreshKey,
  onOpen,
}: {
  attachment: IFormAttachment;
  guests: string[];
  /** Changing it reloads the counts. */
  refreshKey: number;
  onOpen: () => void;
}) {
  const intl = useIntl();
  const { title, fallbackLabel } = useAttachedFormTitle(attachment);
  // Counts only need public data, so no signer prompt until the host opens it.
  const { state } = useFormResponses(attachment.naddr, false, refreshKey);
  const viewLabel = intl.formatMessage({ id: "formResponses.viewButton" });

  let summary: string;
  let responded: string[] = [];
  if (state.status === "loading") {
    summary = intl.formatMessage({ id: "formResponses.loading" });
  } else if (state.status === "error") {
    summary = intl.formatMessage({ id: "formResponses.loadError" });
  } else if (guests.length > 0) {
    const isGuest = new Set(guests);
    responded = state.responses
      .map((r) => r.pubkey)
      .filter((pubkey) => isGuest.has(pubkey));
    summary = intl.formatMessage(
      { id: "formResponses.guestsResponded" },
      { count: responded.length, total: guests.length },
    );
  } else {
    summary = intl.formatMessage(
      { id: "formResponses.count" },
      { count: state.responses.length },
    );
  }

  return (
    <Box
      data-testid="form-responses-card"
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1.5,
        p: 1.5,
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
      }}
    >
      <Box
        sx={{
          display: "grid",
          placeItems: "center",
          flexShrink: 0,
          width: 40,
          height: 40,
          borderRadius: 1,
          bgcolor: "action.hover",
        }}
      >
        <AssignmentOutlinedIcon fontSize="small" />
      </Box>
      <Box flex={1} minWidth={0}>
        <Typography fontWeight={600} noWrap>
          {title ?? fallbackLabel}
        </Typography>
        <Stack direction="row" alignItems="center" spacing={1}>
          {responded.length > 0 && (
            <AvatarStack
              items={responded.map((pubkey) => ({ name: pubkey }))}
              size={20}
              max={3}
            />
          )}
          <Typography variant="body2" color="text.secondary" noWrap>
            {summary}
          </Typography>
        </Stack>
      </Box>
      <Button
        variant="outlined"
        onClick={onOpen}
        sx={{ flexShrink: 0, display: { xs: "none", sm: "inline-flex" } }}
      >
        {viewLabel}
      </Button>
      <IconButton
        aria-label={viewLabel}
        onClick={onOpen}
        sx={{ display: { xs: "inline-flex", sm: "none" } }}
      >
        <ChevronRightIcon />
      </IconButton>
    </Box>
  );
}
