// Runs only on loopback with synthetic text, a temporary directory and a local model stub.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { copyFileSync, mkdtempDisposableSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const work = mkdtempDisposableSync(join(tmpdir(), "citehorizon-check-"));
for (const name of ["CiteHorizon.html", "server.mjs"])
  copyFileSync(resolve("dist", name), join(work.path, name));
let online = false,
  interrupted = false,
  failVector = false,
  modelCalls = 0;
const model = createServer(async (req, res) => {
  let raw = "";
  for await (const b of req) raw += b;
  if (!online) {
    res.writeHead(503);
    return res.end();
  }
  if (req.url === "/api/tags")
    return res.end(
      JSON.stringify({
        models: [{ name: "qwen3:latest" }, { name: "nomic-embed-text:latest" }],
      }),
    );
  if (req.url === "/api/embed") {
    if (failVector) {
      res.writeHead(503);
      return res.end();
    }
    return res.end(
      JSON.stringify({
        embeddings: JSON.parse(raw).input.map((s) =>
          s.includes("rain") ? [1, 0] : [0, 1],
        ),
      }),
    );
  }
  if (req.url === "/api/generate") {
    modelCalls++;
    assert.ok(!JSON.parse(raw).prompt.includes("hidden note"));
    res.write('{"response":"河口 [1]","done":false}\n');
    if (!interrupted) res.write('{"response":"","done":true}\n');
    res.end();
    return;
  }
  res.writeHead(404);
  res.end();
});
model.listen(0, "127.0.0.1");
await once(model, "listening");
let proc, endpoint, token;
async function start() {
  proc = spawn(process.execPath, ["server.mjs"], {
    cwd: work.path,
    windowsHide: true,
    stdio: ["ignore", "pipe", "inherit"],
    env: {
      ...process.env,
      CITEHORIZON_PORT: "0",
      CITEHORIZON_DATA_DIR: join(work.path, "state"),
      OLLAMA_BASE_URL: "http://127.0.0.1:" + model.address().port,
      OLLAMA_MODEL: "qwen3:latest",
      OLLAMA_EMBED_MODEL: "nomic-embed-text:latest",
    },
  });
  const stream = createInterface({ input: proc.stdout });
  const [line] = await once(stream, "line", {
    signal: AbortSignal.timeout(6000),
  });
  endpoint = line.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const html = await (await fetch(endpoint)).text();
  token = html.match(/name="citehorizon-token" content="([a-z0-9]+)"/)[1];
  assert.ok(html.includes("connect-src 'self'"));
}
async function stop() {
  if (proc && proc.exitCode === null && proc.signalCode === null) {
    const exited = once(proc, "exit");
    proc.kill();
    await exited;
  }
}
const req = (path, method = "GET", body, headers = {}) =>
  fetch(endpoint + "/api/" + path, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      "x-citehorizon": token,
      "content-type": "application/json",
      ...headers,
    },
  });
const list = async () => await (await req("library")).json();
const upload = async (raw, name = "雨量.txt") =>
  (
    await req("library", "POST", {
      name,
      hash: createHash("sha256").update(raw).digest("hex"),
      size: Buffer.byteLength(raw),
      id: randomUUID(),
      uploadedAt: new Date().toISOString(),
      parts: [{ content: raw, page: null }],
      pages: null,
    })
  ).json();
const ask = async (id, searchOnly = false) => {
  const events = await (
    await req("chat", "POST", { ids: [id], query: "rain", searchOnly })
  ).text();
  return events
    .trim()
    .split("\n\n")
    .map((s) => JSON.parse(s.slice(6)));
};
try {
  await start();
  assert.equal((await fetch(endpoint + "/api/library")).status, 403);
  assert.equal(
    (
      await req("library", "GET", undefined, {
        origin: "https://other.example",
      })
    ).status,
    403,
  );
  assert.equal((await req("library", "POST", { name: "no data" })).status, 400);
  assert.equal((await list()).sources.length, 0);
  const a = await upload("河口 rain gauge");
  const b = await upload("hidden note", "draft.md");
  assert.ok(a.id && b.id);
  assert.equal((await upload("河口 rain gauge")).duplicate, true);
  assert.equal((await list()).sources.length, 2);
  const pins = [{ docId: a.id, position: 1, note: "quoted text" }];
  assert.equal((await req("pins", "PUT", { pins })).status, 200);
  assert.equal(
    (await req("pins", "PUT", { pins: [{ ...pins[0], position: 8 }] })).status,
    409,
  );
  assert.deepEqual((await list()).pins, pins);
  const item = {
    id: randomUUID(),
    round: 2,
    reviewer: "Reviewer 1",
    number: "1",
    kind: "external",
    priority: true,
    stage: "修改中",
    comment: "Give details.",
    zh: "已核对",
    en: "We checked.",
    location: "L. 7",
    notes: "hidden note",
    before: { docId: a.id, position: 1, quote: "rain gauge" },
  };
  const desk = {
    rules: "降雨量 = rainfall",
    checked: [a.id + "/check1"],
    items: [item],
  };
  const put = (desk, revision) => req("desk", "PUT", { desk, revision });
  assert.deepEqual((await list()).desk, { items: [], rules: "", checked: [] });
  assert.equal((await put(desk, 0)).status, 200);
  assert.equal((await put({ ...desk, items: [] }, 0)).status, 409);
  assert.equal(
    (await put({ ...desk, items: [{ ...item, stage: "unexpected" }] }, 1))
      .status,
    400,
  );
  assert.equal(
    (
      await put(
        {
          ...desk,
          items: [{ ...item, before: { ...item.before, quote: "fake" } }],
        },
        1,
      )
    ).status,
    400,
  );
  assert.deepEqual((await list()).desk, desk);
  assert.equal((await ask(a.id)).at(-1).generated, false);
  assert.equal((await ask(b.id))[0].sources.length, 0);
  console.log(
    "PASS loopback, request checks, import, duplicate detection, scope, pin rollback",
  );
  await stop();
  await start();
  assert.deepEqual((await list()).pins, pins);
  assert.deepEqual((await list()).desk, desk);
  assert.equal((await list()).revision, 1);
  console.log(
    "PASS saved reviewer desk, exact quotes, stale writer rejection, SQLite restart",
  );
  online = true;
  assert.equal((await req("library", "PATCH", { id: a.id })).status, 200);
  const reply = await ask(a.id);
  assert.equal(reply[0].mode, "hybrid");
  assert.equal(reply[1].text, "河口 [1]");
  assert.equal(reply[2].generated, true);
  assert.ok(!("vector" in reply[0].sources[0]));
  assert.ok(!("vector" in (await list()).sources[0].parts[0]));
  await ask(a.id, true);
  assert.equal(modelCalls, 1);
  interrupted = true;
  assert.equal((await ask(a.id)).at(-1).generated, false);
  failVector = true;
  assert.equal((await req("library", "PATCH", { id: a.id })).status, 503);
  assert.equal((await ask(a.id, true))[0].mode, "bm25");
  assert.ok((await list()).sources.find((s) => s.id === a.id).indexed);
  assert.equal(
    (await req("library?id=" + a.id + "&revision=0", "DELETE")).status,
    409,
  );
  assert.equal((await list()).sources.length, 2);
  assert.equal(
    (await req("library?id=" + a.id + "&revision=1", "DELETE")).status,
    200,
  );
  const after = await list();
  assert.equal(after.revision, 2);
  assert.deepEqual(after.desk.checked, []);
  const { before, ...retained } = item;
  assert.deepEqual(after.desk.items, [retained]);
  assert.equal((await list()).sources.length, 1);
  assert.equal((await list()).pins.length, 0);
  assert.equal(
    (await req("chat", "POST", { query: "hello", ids: [a.id] })).status,
    400,
  );
  console.log(
    "PASS persistent data, hybrid retrieval, streaming, fallback, cascade removal",
  );
} finally {
  await stop();
  model.close();
  model.closeAllConnections();
  work.remove();
}
