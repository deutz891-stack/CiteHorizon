// Run the portable service on a random loopback port with a disposable SQLite store.
// The model is a local stub. No user library, credentials, or model are needed.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { mkdtempDisposableSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
const state = mkdtempDisposableSync(join(tmpdir(), "citehorizon-connected-"));
const stub = createServer((req, res) => {
  assert.equal(req.url, "/api/tags");
  res.end('{"models":[]}');
});
stub.listen(0, "127.0.0.1");
await once(stub, "listening");
let proc, browser, origin;
async function start() {
  proc = spawn(process.execPath, [resolve("dist/server.mjs")], {
    windowsHide: true,
    cwd: state.path,
    stdio: ["ignore", "pipe", "inherit"],
    env: {
      ...process.env,
      CITEHORIZON_PORT: "0",
      CITEHORIZON_DATA_DIR: state.path,
      OLLAMA_BASE_URL: "http://127.0.0.1:" + stub.address().port,
    },
  });
  const stream = createInterface({ input: proc.stdout });
  const [line] = await once(stream, "line", {
    signal: AbortSignal.timeout(8000),
  });
  origin = line.match(/http:\/\/127\.0\.0\.1:\d+/u)[0];
}
async function stop() {
  if (proc && proc.exitCode === null && proc.signalCode === null) {
    const end = once(proc, "exit");
    proc.kill();
    await end;
  }
}
const errors = [];
const button = (p, name) => p.getByRole("button", { name, exact: true });
const click = (p, name) => button(p, name).click();
async function open() {
  const p = await browser.newPage({
    acceptDownloads: true,
    viewport: { width: 1350, height: 850 },
  });
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:/u, (r) => {
    if (new URL(r.request().url()).origin !== origin) {
      errors.push("Unexpected network request");
      return r.abort();
    }
    return r.continue();
  });
  await p.goto(origin);
  await p.locator(".loading").waitFor({ state: "hidden" });
  return p;
}
async function saved(p, action) {
  const res = p.waitForResponse(
    (r) => r.url().endsWith("/api/desk") && r.request().method() === "PUT",
  );
  await action();
  assert.equal((await res).status(), 200);
  await p
    .getByText("正在保存更改", { exact: true })
    .waitFor({ state: "hidden" });
}
try {
  await start();
  browser = await chromium.launch({
    ...(process.env.BROWSER_PATH
      ? { executablePath: process.env.BROWSER_PATH }
      : { channel: process.platform === "win32" ? "msedge" : "chrome" }),
    args: [
      "--disable-background-networking",
      "--disable-sync",
      "--no-first-run",
    ],
    headless: true,
  });
  const p = await open();
  await click(p, "体验全文检查");
  await p.locator(".finding").first().waitFor();
  await button(p, "转为返修任务").first().click();
  await saved(p, () => click(p, "保存任务"));
  await saved(p, () => button(p, "标为已核查").first().click());
  await click(p, "审稿意见");
  await click(p, "新增意见");
  await p.getByLabel("原始意见").fill("Verify the analysis period.");
  await p.getByLabel("英文回复").fill("Verified against the records.");
  await saved(p, () => click(p, "保存意见"));
  const other = await open();
  await click(other, "审稿意见");
  await saved(p, () =>
    p.locator(".stage").last().selectOption({ label: "待核查" }),
  );
  await other.locator(".stage").last().selectOption({ label: "已完成" });
  await other.getByText(/尚未写入本机/u).waitFor();
  await click(other, "下载备份");
  const result = other.waitForEvent("download");
  await click(other, "下载工作区");
  const draft = JSON.parse(readFileSync(await (await result).path(), "utf8"));
  assert.equal(draft.desk.items.at(-1).stage, "已完成");
  await other.close();
  await p.close();
  await stop();
  await start();
  const q = await open();
  await click(q, "审稿意见");
  assert.equal(await q.locator(".review-item").count(), 2);
  assert.equal(await q.locator(".stage").last().inputValue(), "待核查");
  assert.equal(await q.locator(".ref-link").count(), 2);
  await click(q, "全文检查");
  await click(q, "开始检查");
  await q.locator(".finding").first().waitFor();
  assert.equal(await q.locator(".result-check").count(), 5);
  await click(q, "移除 雾湾河口 · 全文检查示例.md");
  await click(q, "确认移除");
  await q.locator(".doc-info").waitFor({ state: "detached" });
  await q.reload();
  await click(q, "审稿意见");
  await q.locator(".review-item").first().waitFor();
  assert.equal(await q.locator(".ref-link").count(), 0);
  assert.equal(await q.locator(".review-item").count(), 2);
  await q.locator(".review-item").last().getByText("编辑").click();
  assert.equal(
    await q.getByLabel("英文回复").inputValue(),
    "Verified against the records.",
  );
  await q.close();
  assert.deepEqual(errors, []);
  console.log(
    "PASS browser SQLite restart, stale tab backup, decisions, revision links and safe document removal",
  );
} finally {
  await browser?.close();
  await stop();
  stub.close();
  state.remove();
}
