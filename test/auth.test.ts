import { describe, expect, it } from "vitest";
import { constantTimeEqual, requireProxyKey } from "../src/auth";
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

describe("requireProxyKey", () => {
  const env = { PROXY_API_KEY: "super-secret" };
  const req = (headers: Record<string, string> = {}) =>
    new Request("https://worker.test/streamz/3135556", { headers });

  it("is a no-op when no key is configured", () => {
    expect(() => requireProxyKey(req(), {})).not.toThrow();
    expect(() => requireProxyKey(req(), { PROXY_API_KEY: "" })).not.toThrow();
  });

  it("accepts Bearer and X-Api-Key headers", () => {
    expect(() => requireProxyKey(req({ Authorization: "Bearer super-secret" }), env)).not.toThrow();
    expect(() => requireProxyKey(req({ "X-Api-Key": "super-secret" }), env)).not.toThrow();
  });

  it("accepts ?apiKey= (header-less native players)", () => {
    const url = new URL("https://worker.test/streamz/3135556?apiKey=super-secret");
    expect(() => requireProxyKey(req(), env, url)).not.toThrow();
  });

  it("rejects missing and wrong keys", () => {
    expect(() => requireProxyKey(req(), env)).toThrow();
    expect(() => requireProxyKey(req({ Authorization: "Bearer wrong" }), env)).toThrow();
    const url = new URL("https://worker.test/streamz/3135556?apiKey=wrong");
    expect(() => requireProxyKey(req(), env, url)).toThrow();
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
