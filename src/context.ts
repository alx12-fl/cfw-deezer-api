import type { Env } from "./env";

export interface RequestContext {
  request: Request;
  env: Env;
  url: URL;
  params: Record<string, string>;
  ctx?: ExecutionContext;
}

export type Handler = (context: RequestContext) => Promise<Response> | Response;
