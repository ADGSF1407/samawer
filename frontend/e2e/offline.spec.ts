import { expect, test } from "@playwright/test";

import { addAllergy, login, register, uniquePhone } from "./helpers";

test("queues an offline edit and syncs it when back online", async ({ browser, context, page }) => {
  const phone = uniquePhone();
  await register(page, phone);

  await context.setOffline(true);
  await addAllergy(page, "Pollen");

  await expect(page.getByText(/Hors-ligne/)).toBeVisible();
  await expect(page.getByText(/en attente de synchronisation/)).toBeVisible();

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText(/en attente de synchronisation/)).toBeHidden();

  const other = await browser.newContext({ baseURL: "http://127.0.0.1:5001" });
  try {
    const second = await other.newPage();
    await login(second, phone);
    await expect(second.getByText("Pollen", { exact: true })).toBeVisible();
  } finally {
    await other.close();
  }
});
