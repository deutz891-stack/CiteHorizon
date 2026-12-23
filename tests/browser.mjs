import assert from "node:assert/strict";
import { mkdtempDisposableSync, copyFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { checkManuscript } from "./manuscript.mjs";
import { pdf, docx } from "./fixtures.mjs";

const temp = mkdtempDisposableSync(join(tmpdir(), "citehorizon-browser-"));
const file = join(temp.path, "CiteHorizon.html");
copyFileSync("dist/CiteHorizon.html", file);
const browser = await chromium.launch({
  ...(process.env.BROWSER_PATH
    ? { executablePath: process.env.BROWSER_PATH }
    : { channel: process.platform === "win32" ? "msedge" : "chrome" }),
  args: ["--disable-background-networking", "--disable-sync", "--no-first-run"],
  headless: true,
});
const net = [],
  errors = [];
const context = await browser.newContext({
  offline: true,
  acceptDownloads: true,
  viewport: { width: 1350, height: 850 },
});
context.setDefaultTimeout(9000);
context.on("request", (request) => {
  if (/^https?:/i.test(request.url())) net.push(request.url());
});
async function blank() {
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 190));
  });
  page.on("dialog", async (d) => d.accept());
  await page.goto(pathToFileURL(file).href);
  await page.locator(".sample-card").waitFor();
  return page;
}
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
async function download(page, name) {
  const result = page.waitForEvent("download");
  await click(page, name);
  const d = await result;
  return readFileSync(await d.path(), "utf8");
}
async function viewport(page) {
  for (const width of [320, 390, 768, 920, 1080, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    const overflow = await page.evaluate(() =>
      ["body", "header", "main", ".surface"].filter((s) => {
        const el = document.querySelector(s);
        return el && el.scrollWidth > el.clientWidth + 1;
      }),
    );
    assert.deepEqual(overflow, [], "width " + width + " " + overflow.join(","));
  }
}
try {
  await checkManuscript({ blank, click, download, viewport });
  const p = await blank();
  await viewport(p);
  await click(p, "体验双稿核对");
  await p.locator(".pair").first().waitFor();
  assert.equal(await p.locator(".pair").count(), 3);
  assert.deepEqual(await p.locator(".change").allTextContents(), [
    "正负号变化",
    "数值变化",
    "换算后相同",
  ]);
  await viewport(p);
  await click(p, "交换两个版本");
  assert.equal(
    await p.locator(".evidence-line mark").first().textContent(),
    "−0.36 °C",
  );
  await click(p, "交换两个版本");
  await p.getByLabel("筛选核对项").fill("径流");
  const report = await download(p, "导出核对单");
  assert.match(report, /268 mm/);
  assert.match(report, /286 mm/);
  assert.ok(!report.includes("0.36 °C"));
  await p.getByLabel("筛选核对项").fill("");
  await p.locator(".evidence-line").first().click();
  await p.locator("dialog .pin").click();
  await click(p, "关闭");
  await p.locator("nav button").last().click();
  await p.locator("textarea").fill("核对气温的方向 <example>");
  const note = await download(p, "导出笔记");
  assert.ok(
    note.includes("核对气温的方向") &&
      note.includes("SHA-256") &&
      !note.includes("<example>"),
  );
  await click(p, "保存工作区");
  const saved = await download(p, "下载工作区");
  assert.equal(JSON.parse(saved).sources.length, 2);
  await p.close();

  const q = await blank();
  await q.getByLabel("导入工作区").setInputFiles({
    name: "saved.citehorizon",
    mimeType: "application/json",
    buffer: Buffer.from(saved),
  });
  await q.locator("#fast-search").waitFor();
  await q.locator("nav button").last().click();
  assert.equal(
    await q.locator("textarea").inputValue(),
    "核对气温的方向 <example>",
  );
  await q.locator(".snippet").first().click();
  assert.match(await q.locator("dialog blockquote").innerText(), /\+0.36 °C/);
  await click(q, "关闭");
  await click(q, "查原文");
  await q.locator("#fast-search").fill('"−0.36 °C"');
  assert.equal(await q.locator(".results .hit").count(), 1);
  console.log(
    "PASS offline review, filters, evidence, export, session restore and original location",
  );

  const control = q.locator('aside input[accept*=".pdf"]');
  const name = "重复文件名很长的河口记录_真正的最终版本_需要重新核对_2022.txt";
  const extra = (raw) => ({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from(raw),
  });
  await control.setInputFiles([
    {
      name: "三页中文.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(pdf, "base64"),
    },
    {
      name: "水文资料.docx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: Buffer.from(docx, "base64"),
    },
    extra("河口新增潮位监测数 18 个。"),
    extra("河口新增潮位监测数 21 个。"),
    extra("河口新增潮位监测数 21 个。"),
  ]);
  await q.getByRole("alert").waitFor();
  assert.match(await q.getByRole("alert").innerText(), /重复文件/);
  assert.equal(await q.locator(".doc").count(), 6);
  assert.notEqual(
    await q.locator(".doc-info small").nth(4).innerText(),
    await q.locator(".doc-info small").nth(5).innerText(),
  );
  for (const [term, location] of [
    ["blackbird", "第 2 页"],
    ["云海盆地", "第 3 页"],
    ["城市径流", "水文资料.docx"],
  ]) {
    await q.locator("#fast-search").fill(term);
    assert.ok(
      (await q.locator(".results .hit").first().innerText()).includes(location),
    );
  }
  await q.locator(".doc-select").nth(3).click();
  // BM25 can still find the shared term 径流 in the two selected drafts.
  const names = await q.locator(".results .hit-title strong").allTextContents();
  assert.equal(names.length, 2);
  assert.ok(names.every((n) => n.startsWith("雾湾河口观测")));
  await q.locator("#fast-search").fill('"城市径流"');
  assert.equal(await q.locator(".results .hit").count(), 0);
  await viewport(q);
  await q.setViewportSize({ width: 390, height: 844 });
  await click(q, "资料库（6）");
  await click(q, "移除 三页中文.pdf");
  await click(q, "确认移除");
  await q.locator(".doc-list").waitFor();
  assert.equal(await q.locator(".doc").count(), 5);
  await click(q, "收起资料库");
  await q.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(net, []);
  console.log(
    "PASS standalone HTML, 4 formats, bilingual PDF, same names, scope, mobile, removal and zero HTTP requests",
  );
} finally {
  await context.close();
  await browser.close();
  temp.remove();
}
