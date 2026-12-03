import type { JWTPayload } from "jose";
import { describe, expect, test } from "@jest/globals";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import { config } from "@/config.js";
import {
  compareHashes,
  createApiKeyToken,
  parseApiKeyToken,
  hashApiKeySecret,
  hashPassword,
  verifyPassword,
  signAccessToken,
  verifyAccessToken,
  createRefreshToken,
  hashRefreshToken,
  createMinecraftSessionToken,
  hashMinecraftSessionToken,
  createServerInstanceToken,
  hashServerInstanceToken,
} from "@/module/auth/auth.crypto.js";

describe("auth crypto", () => {
  test("API keys contain a public ID and random secret, stored as a peppered HMAC", () => {
    const id = randomUUID();
    const first = createApiKeyToken(id);
    const second = createApiKeyToken(id);
    const parsed = parseApiKeyToken(first.token)!;
    expect(parsed.keyId).toBe(id);
    expect(first.keyId).toBe(id);
    expect(Buffer.from(parsed.secret, "base64url")).toHaveLength(32);
    expect(first.token).not.toBe(second.token);
    expect(first.keyHash).toBe(
      createHmac("sha256", config.auth.apiKeyPepper).update(parsed.secret).digest("hex"),
    );
    expect(hashApiKeySecret(parsed.secret)).toBe(first.keyHash);
    expect(parseApiKeyToken(createApiKeyToken().token)).not.toBeNull();
  });

  test.each(["", "id", "id.", ".secret", "id.secret.extra"])(
    "rejects malformed API key %j",
    (token) => {
      expect(parseApiKeyToken(token)).toBeNull();
    },
  );

  test("compares equal, unequal and different-length hashes", () => {
    expect(compareHashes("abcd", "abcd")).toBe(true);
    expect(compareHashes("abcd", "abce")).toBe(false);
    expect(compareHashes("abcd", "abc")).toBe(false);
  });

  test("password hash verifies only the correct password; absent hash cannot authenticate", async () => {
    const password = "unit-test-password";
    const hash = await hashPassword(password);
    expect(hash).not.toBe(password);
    expect(await verifyPassword(hash, password)).toBe(true);
    expect(await verifyPassword(hash, "incorrect")).toBe(false);
    expect(await verifyPassword(null, password)).toBe(false);
  });

  const claims = {
    sub: "user",
    actorId: "actor",
    role: "moderator",
    sessionId: "session",
    typ: "access",
  } as const;
  const secret = new TextEncoder().encode(config.auth.jwtSecret);

  test("access token round-trips identity and session claims", async () => {
    expect(await verifyAccessToken(await signAccessToken(claims))).toEqual(claims);
  });

  test("legacy token without session ID and actor is accepted", async () => {
    const token = await new SignJWT({ typ: "access", role: "admin", actorId: null })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user")
      .setExpirationTime("5m")
      .sign(secret);
    expect(await verifyAccessToken(token)).toEqual({
      sub: "user",
      actorId: null,
      role: "admin",
      typ: "access",
    });
  });

  test.each([
    [{ typ: "refresh" }, "Invalid access token payload"],
    [{ sub: 123 }, "Invalid access token payload"],
    [{ actorId: 123 }, "Invalid access token actor"],
    [{ role: "superadmin" }, "Invalid access token role"],
    [{ sessionId: 123 }, "Invalid access token session"],
  ] as const)("rejects signed tokens with invalid claims %j", async (patch, message) => {
    const token = await new SignJWT({ ...claims, ...patch } as unknown as JWTPayload)
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("5m")
      .sign(secret);
    await expect(verifyAccessToken(token)).rejects.toThrow(message);
  });

  test("rejects expired and incorrectly signed access tokens", async () => {
    const expired = await new SignJWT(claims)
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime(1)
      .sign(secret);
    const foreign = await new SignJWT(claims)
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode("unrelated-unit-test-signing-secret"));
    await expect(verifyAccessToken(expired)).rejects.toThrow();
    await expect(verifyAccessToken(foreign)).rejects.toThrow();
    await expect(verifyAccessToken("not-a-token")).rejects.toThrow();
  });

  test.each([
    ["refresh", createRefreshToken, hashRefreshToken],
    ["Minecraft", createMinecraftSessionToken, hashMinecraftSessionToken],
    ["server instance", createServerInstanceToken, hashServerInstanceToken],
  ] as const)("%s tokens have random 48-byte secrets and SHA-256 hashes", (_name, create, hash) => {
    const first = create();
    const second = create();
    expect(Buffer.from(first.token, "base64url")).toHaveLength(48);
    expect(first.token).not.toBe(second.token);
    expect(first.tokenHash).toBe(createHash("sha256").update(first.token).digest("hex"));
    expect(hash(first.token)).toBe(first.tokenHash);
  });
});
