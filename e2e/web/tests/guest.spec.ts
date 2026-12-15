import { test, expect, signIn } from "../fixtures/index.js";
import type { Page } from "@playwright/test";
import { TEST_KEYS } from "../../relay/seed/keys.js";

// Logged-out visitors: the calendar stays usable after dismissing the login
// modal, and anything that needs an account asks for a login again.

async function dismissLogin(page: Page) {
  const dialog = page
    .getByRole("dialog")
    .filter({ hasText: "Sign in to Calendar" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close sign in" }).click();
  await expect(dialog).not.toBeVisible();
}

test("guest dismisses the login modal and can still use the calendar", async ({
  page,
}) => {
  await page.goto("/");
  await dismissLogin(page);

  await expect(page.getByTestId("day-hour-cell").first()).toBeVisible();
  await page.getByRole("radio", { name: "Month", exact: true }).click();
  await expect(page).toHaveURL(/\/m\/\d+\/\d+$/);
  await expect(page.getByText("Sign in to Calendar")).not.toBeVisible();
});

test("guest opening a login-only page is asked to log in, and returns to the calendar on dismiss", async ({
  page,
}) => {
  await page.goto("/");
  await dismissLogin(page);

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await dismissLogin(page);
  await expect(page).toHaveURL(/\/[dwm]\/\d+/);
});

test("guest who logs in from a login-only page stays on it", async ({
  page,
}) => {
  await page.goto("/settings");
  await signIn(page, TEST_KEYS.alice);
  await expect(page).toHaveURL(/\/settings/);
  await expect(page.getByTestId("user-avatar")).toBeVisible();
});

test("guest opening the event editor is asked to log in, and dismissing closes it", async ({
  page,
}) => {
  await page.goto("/");
  await dismissLogin(page);

  await page.getByTestId("day-hour-cell").first().click();
  await dismissLogin(page);
  await expect(page.getByPlaceholder("Enter event title")).not.toBeVisible();
});
