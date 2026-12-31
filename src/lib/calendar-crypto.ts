import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { getEnv } from "@/lib/env";

function keyBytes(): Buffer {
  const encoded = getEnv().TOKEN_ENCRYPTION_KEY;
  if (!encoded) throw new Error("Calendar token encryption is not configured.");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("Calendar token encryption key must decode to 32 bytes.");
  return key;
}

/** AES-256-GCM format: 12 byte nonce, 16 byte tag, then ciphertext. */
export function encryptCalendarToken(value: string): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(), nonce);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
}

export function decryptCalendarToken(data: Buffer): string {
  if (data.length < 29) throw new Error("Encrypted calendar token is invalid.");
  const nonce = data.subarray(0, 12);
  const tag = data.subarray(12, 28);
  const ciphertext = data.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", keyBytes(), nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
