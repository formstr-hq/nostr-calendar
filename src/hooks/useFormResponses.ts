import { useCallback, useEffect, useState } from "react";
import type { FormResponse } from "@formstr/sdk";
import { useUser } from "../stores/user";
import {
  fetchLatestFormResponses,
  fetchOwnFormNkeys,
} from "../utils/formAttachment";

export type FormResponsesState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; responses: FormResponse[]; nkeys?: string };

/**
 * Loads the latest response per person for an attached form. With
 * `withKeys`, it first looks up the form's key in the user's own Formstr
 * forms so encrypted answers can be read; that may prompt the signer, so
 * only ask for it on a user action. Changing `refreshKey` reloads.
 */
export function useFormResponses(
  naddr: string,
  withKeys: boolean,
  refreshKey = 0,
) {
  const pubkey = useUser((state) => state.user?.pubkey);
  const [state, setState] = useState<FormResponsesState>({
    status: "loading",
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });

    const load = async () => {
      // A missing or refused key only means the answers stay unreadable.
      const nkeys =
        withKeys && pubkey
          ? await fetchOwnFormNkeys(naddr, pubkey).catch(() => undefined)
          : undefined;
      const responses = await fetchLatestFormResponses(naddr, nkeys);
      if (!cancelled) setState({ status: "ready", responses, nkeys });
    };
    load().catch(() => {
      if (!cancelled) setState({ status: "error" });
    });

    return () => {
      cancelled = true;
    };
  }, [naddr, withKeys, pubkey, attempt, refreshKey]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}
