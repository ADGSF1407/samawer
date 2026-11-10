import { expect, type Page } from "@playwright/test";

export const PIN = "123456";

export function uniquePhone(): string {
  const suffix = `${String(Date.now()).slice(-7)}${Math.floor(Math.random() * 10)}`;
  return `+2217${suffix}`;
}

export async function register(page: Page, phone: string, pin = PIN): Promise<string> {
  await page.goto("/auth");
  await page.getByRole("tab", { name: "Créer un compte" }).click();
  await page.locator("#phone").fill(phone);
  await page.locator("#pin").fill(pin);
  await page.getByRole("button", { name: "Créer mon dossier" }).click();

  const code = (await page.getByTestId("recovery-code").textContent())?.trim() ?? "";
  expect(code.length).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Je l'ai sauvegardée" }).click();
  await expect(page.getByRole("heading", { name: "Mon dossier" })).toBeVisible();
  return code;
}

export async function unlock(page: Page, pin = PIN): Promise<void> {
  await expect(page).toHaveURL(/\/auth$/);
  await page.locator("#pin").fill(pin);
  await page.getByRole("button", { name: "Déverrouiller" }).click();
  await expect(page.getByRole("heading", { name: "Mon dossier" })).toBeVisible();
}

export async function login(page: Page, phone: string, pin = PIN): Promise<void> {
  await page.goto("/auth");
  await page.locator("#phone").fill(phone);
  await page.locator("#pin").fill(pin);
  await page.getByRole("button", { name: "Déverrouiller" }).click();
  await expect(page.getByRole("heading", { name: "Mon dossier" })).toBeVisible();
}

export function section(page: Page, heading: string) {
  return page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: heading, exact: true }) });
}

export async function addAllergy(page: Page, name: string, reaction = "Urticaire"): Promise<void> {
  await section(page, "Allergies").getByRole("button", { name: "Ajouter" }).click();
  await page.locator("#field-allergy-name").fill(name);
  await page.locator("#field-allergy-severity").selectOption("high");
  await page.locator("#field-allergy-reaction").fill(reaction);
  await page.getByRole("dialog").getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
}

export async function editAllergy(page: Page, current: string, next: string): Promise<void> {
  const item = page.locator("li.record-item").filter({ hasText: current });
  await item.getByRole("button", { name: "Modifier" }).click();
  await page.locator("#field-allergy-name").fill(next);
  await page.getByRole("dialog").getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText(next, { exact: true })).toBeVisible();
}
