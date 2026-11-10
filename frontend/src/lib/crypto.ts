const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const KDF_ITERATIONS = 310_000;

export interface Encrypted {
  iv: string;
  ciphertext: string;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function newSalt(): string {
  return toBase64(randomBytes(16));
}

async function deriveBits(secret: string, salt: string, info: string): Promise<Uint8Array<ArrayBuffer>> {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: encoder.encode(`${salt}:${info}`),
      iterations: KDF_ITERATIONS,
      hash: "SHA-256"
    },
    material,
    256
  );
  return new Uint8Array(bits);
}

async function importAesKey(
  raw: Uint8Array<ArrayBuffer>,
  extractable = false
): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, extractable, [
    "encrypt",
    "decrypt"
  ]);
}

export async function deriveAuthKey(pin: string, salt: string): Promise<string> {
  return toBase64(await deriveBits(pin, salt, "auth"));
}

export async function deriveKek(pin: string, salt: string): Promise<CryptoKey> {
  return importAesKey(await deriveBits(pin, salt, "vault"));
}

export async function deriveRecoveryKek(code: string, salt: string): Promise<CryptoKey> {
  return importAesKey(await deriveBits(normalizeRecoveryCode(code), salt, "recovery"));
}

export async function generateDek(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt"
  ]);
}

export async function exportKey(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", key);
  return toBase64(new Uint8Array(raw));
}

export async function importKey(raw: string): Promise<CryptoKey> {
  return importAesKey(fromBase64(raw));
}

export async function encryptJson(key: CryptoKey, value: unknown): Promise<Encrypted> {
  const iv = randomBytes(12);
  const data = encoder.encode(JSON.stringify(value));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
  return { iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ciphertext)) };
}

export async function decryptJson<T>(key: CryptoKey, encrypted: Encrypted): Promise<T> {
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(encrypted.iv) },
    key,
    fromBase64(encrypted.ciphertext)
  );
  return JSON.parse(decoder.decode(plain)) as T;
}

export async function wrapDek(dek: CryptoKey, kek: CryptoKey): Promise<string> {
  const raw = await exportKey(dek);
  const encrypted = await encryptJson(kek, raw);
  return `${encrypted.iv}.${encrypted.ciphertext}`;
}

export async function unwrapDek(
  wrapped: string,
  kek: CryptoKey,
  extractable = false
): Promise<CryptoKey> {
  const [iv, ciphertext] = wrapped.split(".");
  if (!iv || !ciphertext) throw new Error("Clé chiffrée invalide.");
  const raw = await decryptJson<string>(kek, { iv, ciphertext });
  return importAesKey(fromBase64(raw), extractable);
}

const RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";

export function generateRecoveryCode(): string {
  const bytes = randomBytes(20);
  let code = "";
  for (const byte of bytes) code += RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length];
  return (code.match(/.{1,4}/g) ?? [code]).join("-");
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export async function recoveryVerifier(code: string): Promise<string> {
  const data = encoder.encode(`samawer-recovery:${normalizeRecoveryCode(code)}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
