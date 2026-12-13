import { badRequest } from "./http";
import { SEARCH_SECTIONS, type SearchSection } from "./deezer/operations";

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const MAX_AFTER_LENGTH = 2048;
const MAX_QUERY_LENGTH = 200;

export type SearchType = SearchSection | "all";

const SEARCH_TYPES: readonly SearchType[] = ["all", ...SEARCH_SECTIONS];

export function pathId(params: Record<string, string>, name: string): string {
  const value = params[name];
  if (value === undefined || value === "") {
    throw badRequest(`Missing path parameter '${name}'.`);
  }
  if (!ID_PATTERN.test(value)) {
    throw badRequest(`Path parameter '${name}' must match ${ID_PATTERN}.`);
  }
  return value;
}

export function parseLimit(
  url: URL,
  options: { defaultValue?: number; max?: number } = {},
): number {
  const defaultValue = options.defaultValue ?? DEFAULT_LIMIT;
  const max = options.max ?? MAX_LIMIT;
  const raw = url.searchParams.get("limit");

  if (raw === null) {
    return defaultValue;
  }
  if (!/^\d+$/.test(raw)) {
    throw badRequest("'limit' must be a positive integer.");
  }

  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw badRequest(`'limit' must be between 1 and ${max}.`);
  }
  return value;
}

export function parseAfter(url: URL): string | undefined {
  const raw = url.searchParams.get("after");
  if (raw === null) {
    return undefined;
  }
  if (raw.length === 0 || raw.length > MAX_AFTER_LENGTH) {
    throw badRequest(`'after' must be between 1 and ${MAX_AFTER_LENGTH} characters.`);
  }
  return raw;
}

export function parseQuery(url: URL): string {
  const query = url.searchParams.get("q")?.trim();
  if (query === undefined || query === "") {
    throw badRequest("'q' is required.");
  }
  if (query.length > MAX_QUERY_LENGTH) {
    throw badRequest(`'q' must be at most ${MAX_QUERY_LENGTH} characters.`);
  }
  return query;
}

export function parseSearchType(url: URL): SearchType {
  const raw = url.searchParams.get("type") ?? "all";
  if (!SEARCH_TYPES.includes(raw as SearchType)) {
    throw badRequest(`'type' must be one of: ${SEARCH_TYPES.join(", ")}.`);
  }
  return raw as SearchType;
}
