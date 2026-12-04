import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const deriveKey = promisify(scrypt);
const SALT_BYTES = 16;
const KEY_BYTES = 64;
const DUMMY_SALT = Buffer.alloc(SALT_BYTES).toString("hex");
const DUMMY_KEY = Buffer.alloc(KEY_BYTES).toString("hex");

export async function hashPassword(password: string) {
  const salt = randomBytes(SALT_BYTES).toString("hex");
  const key = (await deriveKey(password, salt, KEY_BYTES)) as Buffer;
  return `${salt}:${key.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  passwordHash: string | undefined,
) {
  const [salt = DUMMY_SALT, key = DUMMY_KEY] = passwordHash?.split(":") ?? [];
  // Run the same derivation for an unknown account before returning a failure.
  const actual = (await deriveKey(password, salt, KEY_BYTES)) as Buffer;
  const expected = Buffer.from(key, "hex");
  return (
    expected.length === actual.length &&
    timingSafeEqual(actual, expected) &&
    passwordHash !== undefined
  );
}
