import { expect, test } from "@playwright/test";

import { addAllergy, register, uniquePhone } from "./helpers";

test("creates a share link and renders it without an account", async ({ page }) => {
  await register(page, uniquePhone());
  await addAllergy(page, "Arachide", "Œdème");

  await page.getByRole("link", { name: "Partage" }).click();
  await page.locator("#share-label").fill("Urgence");
  await page.getByRole("button", { name: "Créer un partage" }).click();

  const link = page.locator("#share-link");
  await expect(link).toBeVisible();
  const url = await link.inputValue();
  expect(url).toContain("/s/");
  expect(url).toContain("#");

  const viewer = await page.context().newPage();
  await viewer.goto(url);
  await expect(viewer.getByRole("heading", { name: "Résumé de santé partagé" })).toBeVisible();
  await expect(viewer.getByText("Arachide — high (Œdème)")).toBeVisible();
});
