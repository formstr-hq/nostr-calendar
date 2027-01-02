import type { ReactNode } from "react";
import { Button, IconButton, Stack, Typography } from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { useIntl } from "react-intl";
import { FormResponseCard } from "../../../components/FormResponseCard";
import type { ResponseRow } from "../../../utils/formResponseRows";

export type ResponseNav = {
  index: number;
  total: number;
  onBack: () => void;
  onMove: (delta: -1 | 1) => void;
};

/** One person's answers, with back / previous / next when browsing all. */
export function ResponseDetail({
  person,
  submittedAt,
  rows,
  nav,
}: {
  person: ReactNode;
  submittedAt: string;
  rows: ResponseRow[];
  nav?: ResponseNav;
}) {
  const intl = useIntl();

  return (
    <Stack spacing={2}>
      {nav && (
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
        >
          <Button startIcon={<ArrowBackIcon />} onClick={nav.onBack}>
            {intl.formatMessage({ id: "formResponses.allResponses" })}
          </Button>
          <Stack direction="row" alignItems="center" spacing={0.5}>
            <IconButton
              size="small"
              aria-label={intl.formatMessage({ id: "formResponses.previous" })}
              disabled={nav.index === 0}
              onClick={() => nav.onMove(-1)}
            >
              <ChevronLeftIcon />
            </IconButton>
            <Typography variant="body2" color="text.secondary">
              {intl.formatMessage(
                { id: "formResponses.position" },
                { index: nav.index + 1, total: nav.total },
              )}
            </Typography>
            <IconButton
              size="small"
              aria-label={intl.formatMessage({ id: "formResponses.next" })}
              disabled={nav.index === nav.total - 1}
              onClick={() => nav.onMove(1)}
            >
              <ChevronRightIcon />
            </IconButton>
          </Stack>
        </Stack>
      )}
      <FormResponseCard
        header={
          <>
            {person}
            <Typography variant="caption" color="text.secondary">
              {submittedAt}
            </Typography>
          </>
        }
        rows={rows}
      />
    </Stack>
  );
}
