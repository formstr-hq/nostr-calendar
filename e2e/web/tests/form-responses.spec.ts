import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip19,
  nip44,
  type EventTemplate,
} from "nostr-tools";
import { bytesToHex } from "nostr-tools/utils";
import { Relay } from "nostr-tools/relay";
import { TEST_KEYS, type TestKey } from "../../relay/seed/keys.js";
import { test, expect, navigate } from "../fixtures/index.js";
import {
  addParticipantByNpub,
  createCalendarViaSelect,
  createEventViaDialog,
  futureDate,
  openBookingsViaSidebar,
  openEventModal,
  selectFirstAvailableWeekday,
  uniqueName,
} from "../helpers.js";

const relayUrl = process.env.VITE_TEST_RELAY ?? "ws://localhost:7780";

async function publish(secretKey: Uint8Array, template: EventTemplate) {
  const relay = await Relay.connect(relayUrl);
  try {
    await relay.publish(finalizeEvent(template, secretKey));
  } finally {
    relay.close();
  }
}

/** Publishes a two-question Formstr form and returns its keys and naddr. */
async function seedForm(name: string) {
  const secretKey = generateSecretKey();
  const pubkey = getPublicKey(secretKey);
  const identifier = uniqueName("form");
  await publish(secretKey, {
    kind: 30168,
    created_at: Math.floor(Date.now() / 1000),
    content: "",
    tags: [
      ["d", identifier],
      ["name", name],
      ["relay", relayUrl],
      ["field", "diet", "text", "Dietary requirements", "[]", "{}"],
      ["field", "from", "text", "Travelling from", "[]", "{}"],
    ],
  });
  const naddr = nip19.naddrEncode({
    kind: 30168,
    pubkey,
    identifier,
    relays: [relayUrl],
  });
  return { secretKey, pubkey, identifier, naddr };
}

type SeededForm = Awaited<ReturnType<typeof seedForm>>;

/** Publishes a response encrypted to the form, as Formstr does. */
async function respond(
  form: SeededForm,
  by: TestKey,
  answers: string[],
  secondsAgo = 0,
) {
  const tags = [
    ["response", "diet", answers[0], ""],
    ["response", "from", answers[1], ""],
  ];
  await publish(by.secretBytes, {
    kind: 1069,
    created_at: Math.floor(Date.now() / 1000) - secondsAgo,
    content: nip44.encrypt(
      JSON.stringify(tags),
      nip44.getConversationKey(by.secretBytes, form.pubkey),
    ),
    tags: [["a", `30168:${form.pubkey}:${form.identifier}`]],
  });
}

/** Saves `form` (with its signing key) in `owner`'s Formstr forms list. */
async function addToMyForms(owner: TestKey, form: SeededForm) {
  const entries = [
    [
      "f",
      `${form.pubkey}:${form.identifier}`,
      relayUrl,
      bytesToHex(form.secretKey),
    ],
  ];
  await publish(owner.secretBytes, {
    kind: 14083,
    created_at: Math.floor(Date.now() / 1000),
    content: nip44.encrypt(
      JSON.stringify(entries),
      nip44.getConversationKey(owner.secretBytes, owner.pubkey),
    ),
    tags: [],
  });
}

test("the host sees who filled each attached form and reads the answers", async ({
  authedPage: page,
}) => {
  const host = TEST_KEYS.alice;
  const { bob, dana, carol } = TEST_KEYS;

  // Alice created "Offsite details", so she can read its answers. "Venue
  // survey" isn't in her forms list, so its answers stay encrypted.
  const offsite = await seedForm("Offsite details");
  const venue = await seedForm("Venue survey");
  await addToMyForms(host, offsite);
  // Bob answered twice; only his latest response counts.
  await respond(offsite, bob, ["Vegetarian", "Goa"], 60);
  await respond(offsite, bob, ["Vegan", "Mumbai"]);
  await respond(offsite, carol, ["Gluten free", "Delhi"]);
  await respond(venue, bob, ["None", "Pune"]);

  const title = uniqueName("Offsite");
  await createEventViaDialog(page, {
    date: futureDate(6),
    title,
    calendarName: uniqueName("Forms cal"),
    configure: async (dialog) => {
      await addParticipantByNpub(page, dialog, bob.npub);
      await addParticipantByNpub(page, dialog, dana.npub);
      await dialog.getByText("Attachments — Formstr form").click();
      for (const form of [offsite, venue]) {
        await dialog.getByPlaceholder("Paste form URL").fill(form.naddr);
        await dialog.getByRole("button", { name: "Add", exact: true }).click();
      }
    },
  });

  const modal = await openEventModal(page, title);
  const card = (name: string) =>
    modal.getByTestId("form-responses-card").filter({ hasText: name });
  const offsiteCard = card("Offsite details");
  const venueCard = card("Venue survey");
  await expect(offsiteCard).toContainText("1 of 2 guests responded", {
    timeout: 20_000,
  });
  await expect(venueCard).toContainText("1 of 2 guests responded");

  // Owned form: guests who responded, who hasn't, and an outside responder.
  await offsiteCard.getByRole("button", { name: "View responses" }).click();
  const responses = page.getByRole("dialog").last();
  await expect(responses.getByText("Responded · 1")).toBeVisible({
    timeout: 20_000,
  });
  await expect(responses.getByText("Waiting · 1")).toBeVisible();
  await expect(responses.getByText("Not on the guest list · 1")).toBeVisible();
  await expect(responses.getByText("Not filled yet")).toBeVisible();
  await expect(
    responses.getByRole("link", { name: "Charts & export in Formstr" }),
  ).toHaveAttribute(
    "href",
    new RegExp(`^https://formstr\\.app/s/${offsite.naddr}#nkeys1`),
  );

  await responses
    .getByRole("listitem")
    .filter({ hasText: "Bob" })
    .getByRole("button", { name: "View answers" })
    .click();
  await expect(responses.getByText("Dietary requirements")).toBeVisible();
  await expect(responses.getByText("Vegan")).toBeVisible();
  await expect(responses.getByText("Mumbai")).toBeVisible();
  await expect(responses.getByText("Goa")).toHaveCount(0);
  await expect(responses.getByText("1 of 2")).toBeVisible();

  await responses.getByRole("button", { name: "Next response" }).click();
  await expect(responses.getByText("Gluten free")).toBeVisible();
  await expect(responses.getByText("2 of 2")).toBeVisible();

  await responses.getByRole("button", { name: "All responses" }).click();
  await expect(responses.getByText("Responded · 1")).toBeVisible();
  await responses.getByRole("button", { name: "close" }).click();
  await expect(responses.getByText("Responded · 1")).toBeHidden();

  // Form Alice doesn't own: who responded is shown, the answers aren't.
  // Opened from the keyboard.
  await venueCard.getByRole("button", { name: "View responses" }).focus();
  await page.keyboard.press("Enter");
  const locked = page.getByRole("dialog").last();
  await expect(
    locked.getByText("Only the form's creator can read these answers."),
  ).toBeVisible({ timeout: 20_000 });
  await expect(locked.getByText("Responded · 1")).toBeVisible();
  await expect(
    locked.getByRole("button", { name: "View answers" }),
  ).toHaveCount(0);
  await expect(
    locked.getByRole("link", { name: "Charts & export in Formstr" }),
  ).toHaveCount(0);

  // A response that arrives while the page is open shows up on the card
  // once the dialog closes.
  await respond(venue, dana, ["None", "Delhi"]);
  await locked.getByRole("button", { name: "close" }).click();
  await expect(venueCard).toContainText("2 of 2 guests responded", {
    timeout: 20_000,
  });

  // Out of all her calendars, the event page shows the respond panel; its
  // "View responses" still knows the guest list.
  await modal.getByRole("button", { name: "More options" }).click();
  const eventUrl = await page
    .getByRole("menuitem", { name: "Open event in new tab" })
    .getAttribute("href");
  await page.getByRole("menuitem", { name: "Delete Event" }).click();
  const deleteDialog = page
    .getByRole("dialog")
    .filter({ hasText: "Delete Event" });
  await deleteDialog.getByTestId("delete-option-remove").click();
  await deleteDialog.getByRole("button", { name: "Confirm" }).click();
  await expect(deleteDialog).not.toBeVisible({ timeout: 20_000 });

  await navigate(page, eventUrl!);
  await page
    .getByRole("button", { name: "View responses" })
    .first()
    .click({ timeout: 20_000 });
  const fromPanel = page.getByRole("dialog").last();
  await expect(fromPanel.getByText("Waiting · 1")).toBeVisible({
    timeout: 20_000,
  });
  await expect(fromPanel.getByText("Not on the guest list · 1")).toBeVisible();
});

test("the host reads a booker's intake answers from the booking inbox", async ({
  danaPage: host,
  bobPage: bob,
}) => {
  const intake = await seedForm("Intake questions");
  await addToMyForms(TEST_KEYS.dana, intake);

  await navigate(host, "/schedule/create");
  await host
    .getByRole("textbox", { name: "Title", exact: true })
    .fill(uniqueName("Intake call"));
  await host.getByPlaceholder("Paste form URL").fill(intake.naddr);
  await host.getByRole("button", { name: "Add", exact: true }).click();
  await host.getByRole("button", { name: "Create page", exact: true }).click();
  await host.waitForURL("**/schedule/edit/naddr*", { timeout: 20_000 });
  const pageUrl = await host.getByLabel("booking page link").inputValue();
  // Starts the host's live booking-request subscription (see booking.spec).
  await openBookingsViaSidebar(host);

  // Bob books and answers the form in Formstr's own renderer, so the host
  // reads a response the SDK really encrypted.
  const meetingTitle = uniqueName("Intake meeting");
  await navigate(bob, pageUrl, TEST_KEYS.bob);
  await selectFirstAvailableWeekday(bob);
  const slots = bob
    .getByRole("button", { name: /\d{1,2}:\d{2}/ })
    .and(bob.locator(":enabled"));
  await expect(slots.first()).toBeVisible({ timeout: 15_000 });
  await slots.first().click();
  const confirm = bob.getByRole("dialog", { name: "Confirm Booking" });
  await confirm.getByLabel("Meeting title").fill(meetingTitle);
  await createCalendarViaSelect(bob, confirm, uniqueName("Bob intake cal"));
  await confirm
    .getByRole("button", { name: "Answer some questions and confirm" })
    .click();
  const formDialog = bob
    .getByRole("dialog")
    .filter({ hasText: "Intake questions" });
  // The SDK's form HTML doesn't tie labels to inputs; fields are in order.
  const fields = formDialog.getByRole("textbox");
  await fields.nth(0).fill("Vegetarian");
  await fields.nth(1).fill("Bengaluru");
  await formDialog.getByRole("button", { name: "Submit" }).click();
  await bob.waitForURL("**/bookings", { timeout: 20_000 });

  await openBookingsViaSidebar(host);
  const requestCard = host
    .getByTestId("booking-request-card")
    .filter({ hasText: meetingTitle });
  await expect(requestCard).toBeVisible({ timeout: 30_000 });
  await requestCard.click();
  await host.getByRole("button", { name: "View responses" }).click();

  // Opens straight on the booker's answers, without the guest-list view.
  const answers = host.getByRole("dialog");
  await expect(answers.getByText("Vegetarian")).toBeVisible({
    timeout: 20_000,
  });
  await expect(answers.getByText("Bengaluru")).toBeVisible();
  await expect(answers.getByText("Travelling from")).toBeVisible();
  await expect(
    answers.getByRole("button", { name: "All responses" }),
  ).toHaveCount(0);
});
