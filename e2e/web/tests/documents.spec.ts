import { SimplePool } from "nostr-tools/pool";
import { test, expect, navigate } from "../fixtures/index.js";
import {
  createEventViaDialog,
  openEventEditor,
  openEventModal,
} from "../helpers.js";
import { publishEvent, testRelayUrl } from "../../relay/seed/publish.js";
import { TEST_KEYS } from "../../relay/seed/keys.js";
import { getPublicKey, matchFilters, nip19, nip44 } from "nostr-tools";

import { hexToBytes } from "nostr-tools/utils";
import { decodeNKeys } from "../../../src/utils/documentKeys";
import {
  discoverDocuments,
  resolveDocument,
} from "../../../src/nostr/documentDiscovery";

for (const mobile of [false, true]) {
  test(`document picker, forms regression, persistence and removal (${mobile ? "mobile" : "desktop"})`, async ({
    authedPage: page,
  }) => {
    if (mobile) await page.setViewportSize({ width: 390, height: 844 });
    const prefix = `Docs ${Date.now()} ${mobile}`;
    const date = mobile ? "2027-04-15" : "2027-04-14";
    const key = TEST_KEYS.alice;
    const ids = [`${prefix}-1`, `${prefix}-2`];
    for (const [i, id] of ids.entries())
      await publishEvent(testRelayUrl(), key, {
        kind: 33457,
        tags: [["d", id]],
        content: nip44.encrypt(
          `# ${prefix} ${i + 1}`,
          nip44.getConversationKey(key.secretBytes, key.pubkey),
        ),
      });
    await createEventViaDialog(page, {
      date,
      title: prefix,
      calendarName: `Attachment calendar ${Date.now()}-${mobile}`,
      configure: async (dialog) => {
        await dialog.getByRole("button", { name: /Attachments/ }).click();
        await expect(
          dialog.getByRole("button", { name: "My Forms" }),
        ).toBeVisible();
        await dialog.getByRole("button", { name: "My Docs" }).click();
        const picker = page.getByRole("dialog", {
          name: "My Docs",
          exact: true,
        });
        await picker.getByLabel("Search documents").fill(prefix);
        await picker
          .getByRole("checkbox", {
            name: `${prefix} 1 · Personal`,
            exact: true,
          })
          .check({ timeout: 60000 });
        await picker
          .getByRole("checkbox", {
            name: `${prefix} 2 · Personal`,
            exact: true,
          })
          .check();
        await picker.getByRole("button", { name: "Add selected" }).click();
        await expect(
          dialog.getByText(`${prefix} 1`, { exact: true }),
        ).toBeVisible();
        await expect(dialog.getByLabel("Paste document URL")).toHaveCount(0);
        await dialog.getByRole("button", { name: "My Docs" }).click();
        await picker.getByLabel("Search documents").fill(prefix);
        await expect(
          picker.getByRole("checkbox", {
            name: `${prefix} 1 · Personal`,
            exact: true,
          }),
        ).toBeDisabled();
        await picker.getByRole("button", { name: "Cancel" }).click();
      },
    });
    // Desktop event dialogs and mobile sheets share the same editor state.
    if (mobile) await page.setViewportSize({ width: 1280, height: 900 });
    await navigate(page, `/d/${date.replaceAll("-", "/")}`);
    let detail = await openEventModal(page, prefix);
    await expect(
      detail.getByRole("link").filter({ hasText: prefix }),
    ).toHaveCount(2);
    await expect(
      detail.getByText(`${prefix} 1`, { exact: true }),
    ).toBeVisible();
    await detail.getByRole("button", { name: /^close$/i }).click();
    await expect(detail).not.toBeVisible();
    await openEventEditor(page, prefix);
    const editor = page;
    await editor
      .getByText(`${prefix} 1`, { exact: true })
      .locator("..")
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    await editor.getByRole("button", { name: "Save Event" }).click();
    await expect(page.getByTestId("event-title")).not.toBeVisible();
    await navigate(page, `/d/${date.replaceAll("-", "/")}`);
    detail = await openEventModal(page, prefix);
    await expect(
      detail.getByRole("link").filter({ hasText: prefix }),
    ).toHaveCount(1);
    await expect(
      detail.getByText(`${prefix} 2`, { exact: true }),
    ).toBeVisible();
  });
}

for (const access of ["view", "edit"] as const) {
  test(`creates a ${access} page on a stable shared root and preserves forms after reload`, async ({
    authedPage: page,
  }) => {
    const title = `Create ${access} document event ${Date.now()}`;
    const date = access === "view" ? "2027-04-16" : "2027-04-17";
    const docTitle = `New ${access} agenda ${Date.now()}`;
    const form = nip19.naddrEncode({
      kind: 30168,
      pubkey: TEST_KEYS.alice.pubkey,
      identifier: "existing-form",
    });
    await createEventViaDialog(page, {
      date,
      title,
      calendarName: `Creation calendar ${Date.now()}`,
      configure: async (dialog) => {
        await dialog.getByRole("button", { name: /Attachments/ }).click();
        await expect(dialog.getByLabel("Paste document URL")).toHaveCount(0);
        await dialog.getByPlaceholder("Paste form URL").fill(form);
        await dialog.getByRole("button", { name: "Add", exact: true }).click();
        await dialog
          .getByRole("button", { name: "Create document", exact: true })
          .click();
        const create = page.getByRole("dialog", {
          name: "Create document",
          exact: true,
        });
        await expect(
          create.getByRole("button", { name: "Create and attach" }),
        ).toBeDisabled();
        await expect(
          create.getByRole("combobox", { name: "Participant access" }),
        ).toHaveText("View only");
        if (access === "edit") {
          await create
            .getByRole("combobox", { name: "Participant access" })
            .click();
          await page
            .getByRole("option", { name: "Can edit", exact: true })
            .click();
          await expect(
            create.getByText(/Anyone with this page link can edit/),
          ).toBeVisible();
        }
        await create.getByLabel("Document title").fill(docTitle);
        await create
          .getByLabel("Content (optional)")
          .fill("Private agenda body");
        await create.getByRole("button", { name: "Create and attach" }).click();
        await expect(create).not.toBeVisible({ timeout: 30000 });
        await expect(dialog.getByText(docTitle, { exact: true })).toBeVisible();
        // My Docs reads and decrypts the newly published Pages event, not editor state.
        await dialog.getByRole("button", { name: "My Docs" }).click();
        const picker = page.getByRole("dialog", {
          name: "My Docs",
          exact: true,
        });
        await picker.getByLabel("Search documents").fill(docTitle);
        await expect(
          picker.getByRole("checkbox", {
            name: `${docTitle} · Personal`,
            exact: true,
          }),
        ).toBeDisabled({ timeout: 30000 });
        await picker.getByRole("button", { name: "Cancel" }).click();
      },
    });
    await navigate(page, `/d/${date.replaceAll("-", "/")}`);
    const detail = await openEventModal(page, title);
    const href = await detail
      .getByRole("link", { name: docTitle, exact: true })
      .getAttribute("href");
    expect(href).toMatch(/^https:\/\/pages\.formstr\.app\/doc\/naddr1/);
    const keys = decodeNKeys(new URL(href!).hash.slice(1));
    expect(keys.editKey).toBeUndefined();
    const viewKey = keys.viewKey;
    const secret = hexToBytes(viewKey);
    const room = getPublicKey(secret);
    const conversationKey = nip44.getConversationKey(secret, room);
    const pointer = nip19.decode(new URL(href!).pathname.split("/").pop()!);
    if (pointer.type !== "naddr")
      throw new Error("Expected a document address");
    const pool = new SimplePool();
    try {
      const rows = await pool.querySync([testRelayUrl()], {
        kinds: [33457],
        authors: [pointer.data.pubkey],
        "#d": [pointer.data.identifier],
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].tags).toEqual([
        ["d", pointer.data.identifier],
        ...(access === "edit" ? [["a", room]] : []),
      ]);
      expect(rows[0].content).not.toContain(docTitle);
      expect(nip44.decrypt(rows[0].content, conversationKey)).toBe(
        `# ${docTitle}\n\nPrivate agenda body`,
      );
      const root = `33457:${pointer.data.pubkey}:${pointer.data.identifier}`;
      const metadata = await pool.querySync([testRelayUrl()], {
        kinds: [34579],
        authors: [pointer.data.pubkey],
        "#d": [root],
      });
      expect(metadata).toHaveLength(1);
      const [record] = metadata;
      expect(JSON.stringify(record)).not.toContain(viewKey);
      expect(record.tags).toEqual([
        ["d", root],
        ...(access === "edit" ? [["owner_view_key", expect.any(String)]] : []),
      ]);
      if (access === "edit") {
        expect(
          JSON.parse(nip44.decrypt(record.content, conversationKey)),
        ).toEqual({
          v: 2,
          mode: "open",
          title: docTitle,
          tags: [],
          members: [],
        });
      }
      const recovery = access === "edit" ? record.tags[1][1] : record.content;
      const ownerConversation = nip44.getConversationKey(
        TEST_KEYS.alice.secretBytes,
        TEST_KEYS.alice.pubkey,
      );
      const decrypted = nip44.decrypt(recovery, ownerConversation);
      if (access === "edit") expect(decrypted).toBe(viewKey);
      else expect(JSON.parse(decrypted)).toEqual({ tags: [], viewKey });
      expect(() => nip44.decrypt(recovery, conversationKey)).toThrow();
      expect(() =>
        nip44.decrypt(
          recovery,
          nip44.getConversationKey(
            TEST_KEYS.bob.secretBytes,
            TEST_KEYS.bob.pubkey,
          ),
        ),
      ).toThrow();

      // Start from a fresh owner snapshot, without the event or share URL.
      const discovered = await discoverDocuments({
        pubkey: TEST_KEYS.alice.pubkey,
        fetch: async (filters) =>
          [...rows, ...metadata].filter((event) =>
            matchFilters(filters, event),
          ),
        decryptOwn: async (content) =>
          nip44.decrypt(content, ownerConversation),
      });
      expect(discovered.incomplete).toBe(false);
      expect(discovered.documents).toEqual([
        {
          naddr: nip19.naddrEncode({ ...pointer.data, relays: [] }),
          title: docTitle,
          source: "personal",
        },
      ]);
      // A participant uses their own signer and the same document id and room.
      // Read-only links ignore their writes; open rosters accept them at the original root.
      await publishEvent(testRelayUrl(), TEST_KEYS.bob, {
        kind: 33457,
        tags: [
          ["d", pointer.data.identifier],
          ["a", room],
        ],
        created_at: rows[0].created_at + 1,
        content: nip44.encrypt("# Participant revision", conversationKey),
      });
      const rootNaddr = new URL(href!).pathname.split("/").pop()!;
      const observed: string[] = [];
      const resolved = await resolveDocument(
        { naddr: rootNaddr, viewKey },
        {
          pubkey: TEST_KEYS.bob.pubkey,
          decryptOwn: async () => {
            throw new Error("Must use the shared capability");
          },
          fetch: async (filters) => {
            const found = (
              await Promise.all(
                filters.map((filter) =>
                  pool.querySync([testRelayUrl()], filter),
                ),
              )
            ).flat();
            for (const event of found.filter((event) => event.kind === 33457))
              observed.push(nip44.decrypt(event.content, conversationKey));
            return found;
          },
        },
      );
      expect(resolved?.naddr).toBe(rootNaddr);
      expect(observed.includes("# Participant revision")).toBe(
        access === "edit",
      );
    } finally {
      pool.close([testRelayUrl()]);
    }

    await expect(detail.getByText(docTitle, { exact: true })).toBeVisible();
    await detail.getByRole("button", { name: /^close$/i }).click();
    await expect(detail).not.toBeVisible();
    await openEventEditor(page, title);
    await expect(page.getByText(form, { exact: true })).toBeVisible();
    await expect(page.getByText(docTitle, { exact: true })).toBeVisible();
  });
}
