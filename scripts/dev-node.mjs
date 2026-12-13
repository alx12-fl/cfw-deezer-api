// Local development server that runs the Worker under Node instead of workerd.
// Useful when `wrangler dev` cannot start on the host machine.
import { build } from "esbuild";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

function loadDevVars() {
  const vars = {};
  let text;
  try {
    text = readFileSync(new URL("../.dev.vars", import.meta.url), "utf8");
  } catch {
    return vars;
  }

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    vars[key] = value;
  }
  return vars;
}

const env = loadDevVars();
const port = Number(env.PORT ?? process.env.PORT ?? 8787);

const result = await build({
  entryPoints: [fileURLToPath(new URL("../src/index.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  write: false,
  loader: { ".yaml": "text" },
  logLevel: "silent",
});

const code = result.outputFiles?.[0]?.text;
if (code === undefined) {
  throw new Error("esbuild produced no output");
}

const moduleUrl = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
const worker = (await import(moduleUrl)).default;

const server = createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;

  const headers = new Headers();
  for (const [key, value] of Object.entries(request.headers)) {
    if (
      ["host", "connection", "content-length", "transfer-encoding", "expect", "keep-alive", "upgrade"].includes(
        key,
      )
    ) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else if (value !== undefined) {
      headers.set(key, value);
    }
  }

  const hasBody = body !== undefined && request.method !== "GET" && request.method !== "HEAD";
  const workerRequest = new Request(
    `http://${request.headers.host ?? `localhost:${port}`}${request.url ?? "/"}`,
    {
      method: request.method ?? "GET",
      headers,
      ...(hasBody ? { body } : {}),
    },
  );

  try {
    const workerResponse = await worker.fetch(workerRequest, env, {
      waitUntil() {},
      passThroughOnException() {},
    });
    response.statusCode = workerResponse.status;
    workerResponse.headers.forEach((value, key) => response.setHeader(key, value));
    response.end(Buffer.from(await workerResponse.arrayBuffer()));
  } catch (error) {
    console.error(error);
    response.statusCode = 500;
    response.end("Internal error");
  }
});

server.listen(port, () => {
  console.log(`Deezer proxy listening on http://localhost:${port}/docs`);
  console.log(`Loaded secrets: ${Object.keys(env).join(", ") || "(none)"}`);
});
