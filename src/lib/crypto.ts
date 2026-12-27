/**
 * Password hashing utilities using PBKDF2-SHA256 (Web Crypto API).
 *
 * Stored format:  pbkdf2-sha256$<iterations>$<saltHex>$<hashHex>
 * Legacy format:  <saltHex>:<sha256Hex>  (accepted for verification only and
 *                 transparently re-hashed on the next successful login).
 */

const PBKDF2_PREFIX = "pbkdf2-sha256";
export const PBKDF2_ITERATIONS = 210_000;
const PBKDF2_KEY_BYTES = 32;
const SALT_BYTES = 16;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  if (hex.length % 2 !== 0) throw new Error("Invalid hex string");
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function generateSalt(): string {
  const array = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(array);
  return toHex(array);
}

async function derivePbkdf2(password: string, saltHex: string, iterations: number): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: fromHex(saltHex),
      iterations,
    },
    keyMaterial,
    PBKDF2_KEY_BYTES * 8,
  );
  return new Uint8Array(bits);
}

async function legacySha256(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(password + salt);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return toHex(new Uint8Array(hashBuffer));
}

/**
 * Hash a password using PBKDF2-SHA256 with a random salt.
 */
export async function hashPassword(password: string, salt?: string): Promise<string> {
  const actualSalt = salt || generateSalt();
  const derived = await derivePbkdf2(password, actualSalt, PBKDF2_ITERATIONS);
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${actualSalt}$${toHex(derived)}`;
}

/**
 * Verify a password against a stored hash (PBKDF2 or legacy salted SHA-256).
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  try {
    if (storedHash.startsWith(`${PBKDF2_PREFIX}$`)) {
      const parts = storedHash.split("$");
      if (parts.length !== 4) return false;
      const iterations = Number(parts[1]);
      const salt = parts[2];
      const expected = fromHex(parts[3]);
      if (!Number.isInteger(iterations) || iterations < 10_000 || !/^[0-9a-f]+$/i.test(salt)) {
        return false;
      }
      const derived = await derivePbkdf2(password, salt, iterations);
      return constantTimeEqual(derived, expected);
    }

    // Legacy format: salt:sha256(password + salt)
    const [salt, hash] = storedHash.split(":");
    if (!salt || !hash) return false;
    const computed = await legacySha256(password, salt);
    if (computed.length !== hash.length) return false;
    let diff = 0;
    for (let i = 0; i < computed.length; i++) diff |= computed.charCodeAt(i) ^ hash.charCodeAt(i);
    return diff === 0;
  } catch {
    return false;
  }
}

/**
 * Check whether a stored value is already hashed (new PBKDF2 or legacy SHA-256).
 */
export function isHashedPassword(password: string): boolean {
  if (password.startsWith(`${PBKDF2_PREFIX}$`)) {
    return /^pbkdf2-sha256\$\d+\$[0-9a-f]{32}\$[0-9a-f]{64}$/i.test(password);
  }
  return /^[0-9a-f]{32}:[0-9a-f]{64}$/.test(password);
}

/**
 * True when a stored hash uses an outdated algorithm/iteration count and
 * should be transparently upgraded after the next successful login.
 */
export function needsPasswordRehash(storedHash: string): boolean {
  return !storedHash.startsWith(`${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$`);
}
