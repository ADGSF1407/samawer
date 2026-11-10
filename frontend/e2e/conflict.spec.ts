import { expect, test } from "@playwright/test";

import { addAllergy, editAllergy, login, register, uniquePhone, unlock } from "./helpers";

test("detects a stale edit and can force the local version", async ({ browser, page }) => {
  const phone = uniquePhone();
  await register(page, phone);
  await addAllergy(page, "Arachide");

  const other = await browser.newContext({ baseURL: "http://127.0.0.1:5001" });
  try {
    const second = await other.newPage();
    await login(second, phone);
    await expect(second.getByText("Arachide", { exact: true })).toBeVisible();

    await editAllergy(page, "Arachide", "Arachide grillée");
    await editAllergy(second, "Arachide", "Arachide locale");

    await expect(second.getByText(/conflit de version/)).toBeVisible();
    await second.getByRole("button", { name: "Écraser avec ma version" }).click();

    await expect(second.getByText("Arachide locale", { exact: true })).toBeVisible();
    await expect(second.getByText(/conflit de version/)).toBeHidden();

    await second.reload();
    await unlock(second);
    await expect(second.getByText("Arachide locale", { exact: true })).toBeVisible();

    await page.reload();
    await unlock(page);
    await expect(page.getByText("Arachide locale", { exact: true })).toBeVisible();
  } finally {
    await other.close();
  }
});
