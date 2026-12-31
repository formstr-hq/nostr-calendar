import { getRelays } from "../common/relayConfig";
import { getRelayRefresh } from "../dataLayer/relayRefresh";
import { fetchUserProfile } from "./profiles";
import { fetchRelayLists } from "./relays";

// Reuse only recent lookups in the same editor. Long-lived drafts still
// refresh the routing data on save. This does not change any relay timeout.
const MAX_LOOKUP_AGE_MS = 60_000;

export function createInvitationDiscovery() {
  let scope = "";
  let profile: ReturnType<typeof fetchUserProfile> | undefined;
  const routes = new Map<string, Promise<void>>();
  let startedAt = 0;

  function lookup(sender: string, recipients: string[]) {
    const now = Date.now();
    const nextScope = JSON.stringify([sender, getRelays(), getRelayRefresh()]);
    if (scope !== nextScope || now - startedAt >= MAX_LOOKUP_AGE_MS) {
      scope = nextScope;
      startedAt = now;
      routes.clear();
      profile = undefined;
    }
    profile ??= fetchUserProfile(sender);
    const missing = recipients.filter((key) => !routes.has(key));
    if (missing.length) {
      // The worker uses the newest kind 10002 in its store at publish time.
      // Only retain completion, never a separate snapshot of relay addresses.
      const ready = fetchRelayLists(missing).then(() => undefined);
      for (const key of missing) routes.set(key, ready);
    }
    const routing = Promise.all(
      new Set(recipients.map((key) => routes.get(key)!)),
    ).then(() => undefined);
    return { profile, routing };
  }

  return {
    lookup,
    preload(sender: string, recipients: string[]) {
      const pending = lookup(sender, recipients);
      // A failed speculative read must not prevent a normal lookup on save.
      void Promise.all([pending.profile, pending.routing]).catch(() => {
        if (profile === pending.profile) scope = "";
      });
    },
  };
}
