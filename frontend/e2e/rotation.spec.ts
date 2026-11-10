import { expect, test } from "@playwright/test";

import { addAllergy, login, register, uniquePhone } from "./helpers";

test("rotates the record key and keeps data readable after login", async ({ browser, page }) => {
  const phone = uniquePhone();
  await register(page, phone);
  await addAllergy(page, "Arachide");

  await page.getByRole("link", { name: "Réglages" }).click();
  await page.getByRole("button", { name: "Changer la clé" }).click();
  await expect(
    page.getByText("Clé changée. Les autres sessions sont déconnectées.")
  ).toBeVisible();

  await page.getByRole("link", { name: "Dossier" }).click();
  await expect(page.getByText("Arachide", { exact: true })).toBeVisible();

  const other = await browser.newContext({ baseURL: "http://127.0.0.1:5001" });
  try {
    const second = await other.newPage();
    await login(second, phone);
    await expect(second.getByText("Arachide", { exact: true })).toBeVisible();
  } finally {
    await other.close();
  }
});
