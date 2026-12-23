import type { ReactNode } from "react";
import { Box, Stack, Typography } from "@mui/material";
import type { ResponseRow } from "../utils/formResponseRows";

/** Bordered question / answer list for one form response. */
export function FormResponseCard({
  header,
  rows,
}: {
  header: ReactNode;
  rows: ResponseRow[];
}) {
  return (
    <Box
      sx={{
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        overflow: "hidden",
        width: "100%",
      }}
    >
      <Box
        sx={{
          px: 1.5,
          py: 1,
          borderBottom: 1,
          borderColor: "divider",
          bgcolor: "action.hover",
        }}
      >
        {header}
      </Box>
      <Stack spacing={0}>
        {rows.map((row, rowIndex) => (
          <Box
            key={`${row.fieldId}-${rowIndex}`}
            sx={{
              px: 1.5,
              py: 1.25,
              borderTop: rowIndex === 0 ? 0 : 1,
              borderColor: "divider",
            }}
          >
            <Typography variant="caption" color="text.secondary">
              {row.question}
            </Typography>
            <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
              {row.answer}
            </Typography>
          </Box>
        ))}
      </Stack>
    </Box>
  );
}
