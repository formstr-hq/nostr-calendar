import { TEST_KEYS } from "../../relay/seed/keys.js";
import { usePublishActivityStore } from "../../../src/stores/publishActivity.js";
import { test, expect, navigate } from "../fixtures/index.js";
import {
  addParticipantByNpub,
  createCalendarViaSelect,
  uniqueName,
} from "../helpers.js";

test("private save sends the invitation and list together and waits for both", async ({
  authedPage: page,
}) => {
  // Keep the real local relay and signed events. Hold just the worker's
  // responses so that the test does not depend on network or timer speed.
  await page.addInitScript(() => {
    const pending = new Map<string, number>();
    const held = new Map<number, () => void>();
    const lookups: string[] = [];
    const invited: string[] = [];
    Object.assign(window, {
      lookups,
      invited,
      heldKinds: () => [...held.keys()].sort(),
      releaseKind: (kind: number) => held.get(kind)?.(),
    });
    window.Worker = class extends Worker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        let saving = false;
        const send = this.postMessage.bind(this);
        this.postMessage = (message, options) => {
          if (message?.kind === "observe" && message.sync) {
            for (const filter of message.filters) {
              if (filter.kinds?.includes(10002))
                lookups.push(...(filter.authors ?? []));
            }
          }
          if (message?.kind === "publish") {
            const kind = message.event.kind;
            if (kind === 32678) saving = true;
            if (kind === 1059) {
              for (const [tag, value] of message.event.tags)
                if (tag === "p") invited.push(value);
            }
            if (saving && [32678, 1059, 32123].includes(kind))
              pending.set(message.pubId, kind);
          }
          send(
            message,
            Array.isArray(options) ? { transfer: options } : options,
          );
        };
        this.addEventListener("message", (event) => {
          const { data } = event;
          if (data?.kind !== "publishResult") return;
          const kind = pending.get(data.pubId);
          if (!kind) return;
          pending.delete(data.pubId);
          event.stopImmediatePropagation();
          held.set(kind, () => {
            held.delete(kind);
            this.dispatchEvent(new MessageEvent("message", { data }));
          });
        });
      }
    };
  });

  const date = "2027-06-22";
  const title = uniqueName("Parallel save");
  await navigate(page, "/d/2027/06/22");
  await page.locator(`[data-date="${date}"]`).nth(10).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Enter event title").fill(title);
  await createCalendarViaSelect(page, dialog, uniqueName("Save test"));
  await addParticipantByNpub(page, dialog, TEST_KEYS.bob.npub);
  await addParticipantByNpub(page, dialog, TEST_KEYS.carol.npub);
  const lookups = async () => {
    const keys: string[] = await page.evaluate("window.lookups");
    return keys.filter(
      (key) => key === TEST_KEYS.bob.pubkey || key === TEST_KEYS.carol.pubkey,
    );
  };
  const participants = [TEST_KEYS.bob.pubkey, TEST_KEYS.carol.pubkey];
  await expect.poll(lookups).toEqual(participants);
  await dialog
    .getByRole("listitem")
    .filter({ hasText: "Carol" })
    .getByRole("button", { name: "Remove" })
    .click();
  expect(await page.evaluate("window.invited")).toEqual([]);
  await dialog.getByRole("button", { name: "Save Event" }).click();

  const held = () => page.evaluate("window.heldKinds()");
  await expect.poll(held).toEqual([32678]);
  await page.evaluate("window.releaseKind(32678)");
  await expect.poll(held, { timeout: 10_000 }).toEqual([1059, 32123]);
  expect(await lookups()).toEqual(participants);
  expect(await page.evaluate("window.invited")).toEqual([TEST_KEYS.bob.pubkey]);
  await expect(dialog.getByText("Inviting participants")).toBeVisible();
  await page.evaluate("window.releaseKind(1059)");
  await expect(dialog.getByText("Adding to calendar")).toBeVisible();
  await page.evaluate("window.releaseKind(32123)");
  await expect(dialog).toBeHidden();
  await navigate(page, "/d/2027/06/22");
  await expect(page.getByText(title).first()).toBeVisible();
});

test("a failed calendar step waits for pending invites and retries independently", async () => {
  const store = usePublishActivityStore.getState();
  const id = "private-save-retry";
  const relay = "ws://localhost:7780";
  const group = {
    relays: [relay],
    blocking: true,
    parallelGroup: "private-event-delivery",
  };
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  let invites = 0;
  let attempts = 0;
  const save = store.runFlow(id, [
    {
      ...group,
      id: "invite-participants",
      labelId: "event.step.inviteParticipants",
      run: async ({ onRelayComplete }) => {
        invites++;
        await waiting;
        onRelayComplete(relay, true);
      },
    },
    {
      ...group,
      id: "add-to-calendar",
      labelId: "event.step.addToCalendar",
      run: async ({ onRelayComplete }) => {
        if (++attempts === 1) throw new Error("Signer declined");
        onRelayComplete(relay, true);
      },
    },
  ]);
  const states = () =>
    usePublishActivityStore
      .getState()
      .flows[id].steps.map((step) => step.status);
  let finished = false;
  const result = save.catch((err: Error) => {
    finished = true;
    return err.message;
  });
  await expect.poll(states).toEqual(["pending", "error"]);
  expect(finished).toBe(false);
  release();
  expect(await result).toBe("Signer declined");
  expect(states()).toEqual(["ok", "error"]);
  await store.retryStep(id, "add-to-calendar");
  expect(states()).toEqual(["ok", "ok"]);
  expect(invites).toBe(1);
  expect(attempts).toBe(2);
  store.clearFlow(id);
});
