import { describe, expect, it } from "vitest";
import { constantTimeEqual } from "../src/auth";
import { decodeJwtPayload } from "../src/deezer/auth";
import { DeezerAuthError } from "../src/deezer/errors";

function base64url(value: string): string {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

describe("constantTimeEqual", () => {
  it("accepts identical strings", () => {
    expect(constantTimeEqual("super-secret", "super-secret")).toBe(true);
  });

  it("rejects different strings of the same length", () => {
    expect(constantTimeEqual("super-secret", "super-secrat")).toBe(false);
  });

  it("rejects different lengths", () => {
    expect(constantTimeEqual("short", "longer")).toBe(false);
    expect(constantTimeEqual("", "x")).toBe(false);
  });
});

describe("decodeJwtPayload", () => {
  it("decodes a base64url payload", () => {
    const payload = { exp: 1234, userId: "42" };
    const jwt = `header.${base64url(JSON.stringify(payload))}.signature`;
    expect(decodeJwtPayload(jwt)).toEqual(payload);
  });

  it("rejects malformed tokens", () => {
    expect(() => decodeJwtPayload("not-a-jwt")).toThrow(DeezerAuthError);
    expect(() => decodeJwtPayload(`header.${base64url("not json")}.sig`)).toThrow(
      DeezerAuthError,
    );
    expect(() => decodeJwtPayload(`header.${base64url("[1,2]")}.sig`)).toThrow(
      DeezerAuthError,
    );
  });
});
