import { Typography } from "@mui/material";
import { Participant } from "../../../components/Participant";
import type { RSVPStatus } from "../../../utils/types";

/** A responder's profile, or the email of an email guest. */
export function PersonLabel({
  pubkey,
  email,
  rsvp,
}: {
  pubkey: string;
  email?: string;
  rsvp?: RSVPStatus;
}) {
  return email ? (
    <Typography variant="body2" fontWeight={600}>
      {email}
    </Typography>
  ) : (
    <Participant pubKey={pubkey} isAuthor={false} rsvpResponse={rsvp} />
  );
}
