/** Optional loopback-only server. The distribution uses Node built-ins exclusively. */
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  InputError,
  deleteDocument,
  listDocuments,
  readChunks,
  saveDocument,
  replaceVectors,
  readPins,
  readDesk,
  writeDesk,
  writePins,
} from "./lib/library";
import { validateSource } from "./lib/workspace";
import { status, embed, generate, models } from "./lib/ollama";
import {
  MAX_QUERY,
  MAX_LIBRARY,
  type ChatEvent,
  type Passage,
} from "./lib/types";
import { SearchIndex } from "./lib/text";

const token = randomBytes(32).toString("hex");
const home = "127.0.0.1";
const configuredPort = Number(process.env.CITEHORIZON_PORT ?? "4317");
process.env.CITEHORIZON_DATA_DIR ||= fileURLToPath(
  new URL("./.data/", import.meta.url),
);
const page = readFileSync(
  new URL("./CiteHorizon.html", import.meta.url),
  "utf8",
)
  .replace(
    'name="citehorizon-token" content=""',
    'name="citehorizon-token" content="' + token + '"',
  )
  .replace("connect-src 'none'", "connect-src 'self'");
let endpoint = "";
let index: SearchIndex | undefined;

function json(res: ServerResponse, data: unknown, code = 200) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}
async function readJSON(req: IncomingMessage, limit = 256 * 1024) {
  if (
    req.headers["content-type"]?.split(";")[0].toLowerCase() !==
    "application/json"
  )
    throw new InputError("需要 JSON 数据。", 415);
  if (Number(req.headers["content-length"]) > limit)
    throw new InputError("请求内容过大。", 413);
  const buffers: Buffer[] = [];
  let total = 0;
  for await (const b of req) {
    total += b.length;
    if (total > limit) throw new InputError("请求内容过大。", 413);
    buffers.push(b);
  }
  try {
    const result = JSON.parse(Buffer.concat(buffers).toString("utf8"));
    if (!result || typeof result !== "object" || Array.isArray(result))
      throw new Error();
    return result;
  } catch {
    throw new InputError("请求格式无效。");
  }
}

function currentLibrary() {
  const docs = listDocuments(models().embed);
  // Vectors stay on the server. The browser builds its own fast text index.
  const parts = new Map<string, Passage[]>();
  for (const row of readChunks(
    docs.map((d) => d.id),
    "",
  )) {
    const fragment = parts.get(row.docId) ?? [];
    fragment.push({ content: row.content, page: row.page });
    parts.set(row.docId, fragment);
  }
  return {
    sources: docs.map((d) => ({ ...d, parts: parts.get(d.id) })),
    pins: readPins(),
    ...readDesk(),
  };
}

async function respond(
  req: IncomingMessage,
  res: ServerResponse,
  signal: AbortSignal,
) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  if (
    "http://" + req.headers.host !== endpoint ||
    (req.headers.origin && req.headers.origin !== endpoint) ||
    req.headers["sec-fetch-site"] === "cross-site"
  )
    throw new InputError("仅允许本机页面访问。", 403);
  const url = new URL(req.url ?? "/", endpoint);
  if (url.origin !== endpoint) throw new InputError("仅限本机。", 403);
  const route = req.method + " " + url.pathname;
  if (route === "GET /") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "frame-ancestors 'none'",
    });
    res.end(page);
    return;
  }
  if (req.headers["x-citehorizon"] !== token)
    throw new InputError("请刷新本机页面。", 403);

  if (route === "GET /api/status") return json(res, await status());
  if (route === "GET /api/library") return json(res, currentLibrary());
  if (route === "POST /api/library") {
    const data = await readJSON(req, 4 * 1024 * 1024);
    let source;
    try {
      source = validateSource(data);
    } catch {
      throw new InputError("资料信息或片段不完整。");
    }
    const result = saveDocument(source, models().embed);
    if (!result.duplicate) index = undefined;
    return json(res, result, result.duplicate ? 200 : 201);
  }
  if (route === "DELETE /api/library") {
    const id = url.searchParams.get("id");
    const result =
      id &&
      deleteDocument(
        id,
        url.searchParams.has("revision")
          ? Number(url.searchParams.get("revision"))
          : undefined,
      );
    if (!result) throw new InputError("资料已移除。", 404);
    index = undefined;
    return json(res, result);
  }
  if (route === "PUT /api/desk") {
    const { desk, revision } = await readJSON(req, 9 * 1024 * 1024);
    return json(res, { revision: writeDesk(desk, revision) });
  }
  if (route === "PUT /api/pins") {
    const { pins } = await readJSON(req, 16 * 1024 * 1024);
    if (
      !Array.isArray(pins) ||
      pins.length > MAX_LIBRARY ||
      pins.some(
        (p) =>
          !p ||
          typeof p.docId !== "string" ||
          !Number.isInteger(p.position) ||
          typeof p.note !== "string" ||
          p.note.length > 1000,
      )
    )
      throw new InputError("摘录格式无效。");
    try {
      writePins(pins);
    } catch {
      throw new InputError("资料已变化。请导出笔记并刷新。", 409);
    }
    return json(res, { saved: pins.length });
  }
  if (route === "PATCH /api/library") {
    const { id } = await readJSON(req);
    if (typeof id !== "string") throw new InputError("缺少资料编号。");
    const state = await status();
    if (!state.vectors) throw new InputError("本机向量模型未就绪。", 503);
    const passages = readChunks([id], state.embed);
    if (!passages.length) throw new InputError("资料已移除。", 404);
    const vectors = await embed(
      passages.map((p) => p.content),
      state.embed,
      signal,
    ).catch(() => {
      throw new InputError("向量建立失败。已保留原文及旧索引。", 503);
    });
    replaceVectors(id, state.embed, vectors);
    index = undefined;
    return json(res, { indexed: true });
  }
  if (route === "POST /api/chat") {
    const { query, ids, searchOnly } = await readJSON(req);
    if (typeof query !== "string" || !query.trim() || query.length > MAX_QUERY)
      throw new InputError("请输入 1 至 1,200 字。");
    const state = await status();
    const docs = listDocuments(state.embed);
    const valid = new Set(docs.map((d) => d.id));
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > valid.size ||
      ids.some((id) => !valid.has(id))
    )
      throw new InputError("请先重新选择资料。");
    const scope = new Set<string>(ids);
    const vector =
      state.vectors && docs.some((d) => scope.has(d.id) && d.indexed)
        ? await embed([query], state.embed, signal)
            .then((v) => v[0])
            .catch(() => undefined)
        : undefined;
    index ??= new SearchIndex(readChunks([...valid], state.embed));
    const { sources, mode } = index.search(query, scope, 5, vector);
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
    function send(event: ChatEvent) {
      if (!signal.aborted) res.write("data: " + JSON.stringify(event) + "\n\n");
    }
    send({ type: "sources", sources, mode });
    if (!sources.length || !state.generate || searchOnly === true) {
      send({
        type: "done",
        generated: false,
        note: !sources.length
          ? "没有匹配的原文。"
          : searchOnly
            ? "已按相关度列出原文。"
            : "本机生成模型未就绪，已保留检索结果。",
      });
    } else {
      let any = false;
      try {
        for await (const text of generate(
          query,
          sources,
          state.model,
          signal,
        )) {
          any ||= Boolean(text.trim());
          send({ type: "token", text });
        }
        send({
          type: "done",
          generated: any,
          note: any ? undefined : "回答为空，请核对原文。",
        });
      } catch {
        send({
          type: "done",
          generated: false,
          note: "生成已中断，保留原文供核对。",
        });
      }
    }
    res.end();
    return;
  }
  throw new InputError("没有找到请求的功能。", 404);
}

const app = createServer((req, res) => {
  const abort = new AbortController();
  res.once("close", () => abort.abort());
  respond(req, res, abort.signal).catch((error) => {
    if (res.destroyed) return;
    if (res.headersSent) {
      res.end();
      return;
    }
    const known = error instanceof InputError;
    json(
      res,
      { error: known ? error.message : "操作失败，请检查本地存储和模型状态。" },
      known ? error.status : 500,
    );
  });
});
app.on("error", (err) => {
  console.error(
    "Cannot start CiteHorizon. Check the port and data directory.",
    err.message,
  );
  process.exitCode = 1;
});
app.listen(configuredPort, home, () => {
  const addr = app.address();
  if (!addr || typeof addr === "string")
    throw new Error("Missing local address");
  endpoint = "http://" + home + ":" + addr.port;
  console.log("CiteHorizon  " + endpoint + "\nCtrl+C to stop.");
});
