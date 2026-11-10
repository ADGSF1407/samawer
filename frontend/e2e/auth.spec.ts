import { expect, test } from "@playwright/test";

import { addAllergy, login, PIN, register, uniquePhone, unlock } from "./helpers";

test("registers, shows the recovery phrase and persists records", async ({ page }) => {
  const phone = uniquePhone();
  const code = await register(page, phone);

  expect(code).toMatch(/[A-Z0-9]/);
  await addAllergy(page, "Arachide");

  await page.reload();
  await unlock(page);
  await expect(page.getByText("Arachide", { exact: true })).toBeVisible();
});

test("locks and unlocks with the PIN", async ({ page }) => {
  const phone = uniquePhone();
  await register(page, phone);
  await addAllergy(page, "Pollen");

  await page.getByRole("button", { name: "Verrouiller" }).click();
  await expect(page).toHaveURL(/\/auth$/);
  await page.locator("#pin").fill(PIN);
  await page.getByRole("button", { name: "Déverrouiller" }).click();

  await expect(page.getByText("Pollen", { exact: true })).toBeVisible();
});

test("logs in from a second device", async ({ browser, page }) => {
  const phone = uniquePhone();
  await register(page, phone);
  await addAllergy(page, "Lactose");

  const other = await browser.newContext({ baseURL: "http://127.0.0.1:5001" });
  try {
    const second = await other.newPage();
    await login(second, phone);
    await expect(second.getByText("Lactose", { exact: true })).toBeVisible();
  } finally {
    await other.close();
  }
});
