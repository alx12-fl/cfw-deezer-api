import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { routes } from "../src/routes";

interface Parameter {
  name?: string;
  schema?: { enum?: string[] };
}

interface Operation {
  operationId?: string;
  description?: string;
  parameters?: Parameter[];
}

interface Spec {
  openapi: string;
  paths: Record<string, Record<string, Operation>>;
}

const specPath = fileURLToPath(new URL("../openapi.yaml", import.meta.url).href);
const spec = parse(readFileSync(specPath, "utf8")) as Spec;

const openApiPathFor = (pattern: string): string =>
  pattern.replace(/:([A-Za-z0-9_]+)/g, "{$1}");

describe("OpenAPI specification", () => {
  it("is an OpenAPI 3.1 document", () => {
    expect(spec.openapi).toMatch(/^3\.1\./);
  });

  it("documents every implemented route with a matching operationId", () => {
    for (const route of routes) {
      const path = openApiPathFor(route.pattern);
      const operation = spec.paths[path]?.[route.method.toLowerCase()];
      expect(operation, `${route.method} ${path}`).toBeDefined();
      expect(operation?.operationId, `${route.method} ${path}`).toBe(route.operationId);
    }
  });

  it("has no undocumented versioned paths", () => {
    const namespaces = ["/v1/", "/v2/", "/public/"];
    const documented = Object.keys(spec.paths)
      .filter((path) => namespaces.some((namespace) => path.startsWith(namespace)))
      .sort();
    const implemented = routes.map((route) => openApiPathFor(route.pattern)).sort();
    expect(documented).toEqual(implemented);
  });

  it("uses unique operationIds", () => {
    const operationIds = Object.values(spec.paths)
      .flatMap((path) => Object.values(path))
      .map((operation) => operation.operationId)
      .filter((id): id is string => id !== undefined);
    expect(new Set(operationIds).size).toBe(operationIds.length);
  });

  it("describes every search type in the prose", () => {
    for (const path of ["/v1/search", "/v2/search"]) {
      const operation = spec.paths[path]?.get;
      const description = (operation?.description ?? "").toLowerCase();
      const typeParameter = operation?.parameters?.find(
        (parameter) => parameter.name === "type",
      );

      for (const value of typeParameter?.schema?.enum ?? []) {
        if (value === "all") {
          continue;
        }
        expect(description, `${path} should mention '${value}'`).toContain(
          value.toLowerCase(),
        );
      }
    }
  });
});
