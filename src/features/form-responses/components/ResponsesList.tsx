import type { ReactNode } from "react";
import {
  Alert,
  Box,
  IconButton,
  LinearProgress,
  List,
  ListItem,
  ListItemText,
  Stack,
  Typography,
} from "@mui/material";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import { useIntl } from "react-intl";
import { SectionLabel } from "../../../components/ui/SectionLabel";

export type ResponderRow = {
  pubkey: string;
  secondary: string;
  /** Set when the answers can be read. */
  onOpen?: () => void;
};

/** Who responded, who hasn't yet, and responders outside the guest list. */
export function ResponsesList({
  guestCount,
  responded,
  waiting,
  others,
  locked,
  renderPerson,
}: {
  /** Number of guests, or undefined to hide the progress summary. */
  guestCount?: number;
  responded: ResponderRow[];
  waiting: ResponderRow[];
  others: ResponderRow[];
  locked: boolean;
  renderPerson: (pubkey: string) => ReactNode;
}) {
  const intl = useIntl();

  const group = (labelId: string, rows: ResponderRow[]) =>
    rows.length > 0 && (
      <Box>
        <SectionLabel color="text.secondary">
          {intl.formatMessage({ id: labelId }, { count: rows.length })}
        </SectionLabel>
        <List disablePadding>
          {/* The profile has its own copy button, so the row itself isn't
              clickable: one explicit control opens the answers. */}
          {rows.map(({ pubkey, secondary, onOpen }) => (
            <ListItem key={pubkey} disableGutters>
              <ListItemText
                primary={renderPerson(pubkey)}
                secondary={secondary}
                slotProps={{ primary: { component: "div" } }}
              />
              {onOpen && (
                <IconButton
                  edge="end"
                  aria-label={intl.formatMessage({
                    id: "formResponses.viewAnswers",
                  })}
                  onClick={onOpen}
                >
                  <ChevronRightIcon />
                </IconButton>
              )}
            </ListItem>
          ))}
        </List>
      </Box>
    );

  return (
    <Stack spacing={2.5}>
      {guestCount !== undefined && guestCount > 0 && (
        <Stack spacing={1}>
          <Typography fontWeight={600}>
            {intl.formatMessage(
              { id: "formResponses.guestsResponded" },
              { count: responded.length, total: guestCount },
            )}
          </Typography>
          <LinearProgress
            variant="determinate"
            value={(responded.length / guestCount) * 100}
          />
        </Stack>
      )}
      {locked && (
        <Alert severity="info" icon={<LockOutlinedIcon fontSize="inherit" />}>
          {intl.formatMessage({ id: "formResponses.locked" })}
        </Alert>
      )}
      {group("formResponses.responded", responded)}
      {group("formResponses.waiting", waiting)}
      {group("formResponses.notGuests", others)}
      {responded.length + waiting.length + others.length === 0 && (
        <Typography color="text.secondary">
          {intl.formatMessage({ id: "formResponses.noResponses" })}
        </Typography>
      )}
    </Stack>
  );
}
