import { chromium } from "playwright-core";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { synthetic } from "./benchmark";
import { newItem, emptyDesk } from "../src/lib/desk";
import { snapshot, type Source } from "../src/lib/workspace";

const file = resolve("dist/CiteHorizon.html");
const url = pathToFileURL(file).href;
const data = synthetic(4000);
const source: Source[] = [];
for (let i = 0; i < data.length; i += 20) {
  const parts = data
    .slice(i, i + 20)
    .map((c) => ({ content: c.content, page: null }));
  const text = parts.map((p) => p.content).join("\n");
  source.push({
    name: data[i].name,
    id: randomUUID(),
    hash: createHash("sha256").update(text).digest("hex"),
    size: Buffer.byteLength(text),
    uploadedAt: new Date(0).toISOString(),
    indexed: false,
    chunks: 20,
    parts,
    pages: null,
  });
}
const fixture = Buffer.from(snapshot(source, []));
const browser = await chromium.launch({
  ...(process.env.BROWSER_PATH
    ? { executablePath: process.env.BROWSER_PATH }
    : { channel: process.platform === "win32" ? "msedge" : "chrome" }),
  headless: true,
  args: ["--disable-background-networking", "--disable-sync"],
});
try {
  const context = await browser.newContext({
    offline: true,
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const openingTimes: number[] = [];
  for (let i = 0; i < 7; i++) {
    await page.goto(url + (i ? "?run=" + i : ""));
    openingTimes.push(
      await page.evaluate(async () => {
        while (!document.querySelector(".sample-card"))
          await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        return performance.now();
      }),
    );
  }
  const before = performance.now();
  await page.getByLabel("导入工作区").setInputFiles({
    name: "fake.citehorizon",
    mimeType: "application/json",
    buffer: fixture,
  });
  await page.locator(".library-foot").filter({ hasText: "4000" }).waitFor();
  const loadMs = performance.now() - before;
  const durations = await page.evaluate(async () => {
    const input = document.querySelector<HTMLInputElement>("#fast-search")!;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    const elapsed: number[] = [];
    for (let i = 0; i < 4; i++)
      for (const word of [
        "soil moisture",
        "夜间气温",
        "case019",
        "R95p",
        "河口",
        "albedo",
        "case097",
        "样本",
      ]) {
        await new Promise(requestAnimationFrame);
        const start = performance.now();
        setter.call(input, word);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await Promise.resolve();
        if (
          !document
            .querySelector(".results .hit")
            ?.textContent?.toLowerCase()
            .includes(word.toLowerCase())
        )
          throw new Error("Missing results for " + word);
        document.querySelector(".results .hit")!.getBoundingClientRect();
        elapsed.push(performance.now() - start);
      }
    return elapsed;
  });
  function q(values: number[], part: number) {
    return +[...values]
      .sort((a, b) => a - b)
      [Math.ceil(part * values.length) - 1].toFixed(1);
  }
  const paper = await context.newPage();
  await paper.goto(url);
  const manuscript = [
    "# Synthetic paper",
    "Abstract",
    "样本量为 18。夜间气温距平为 +0.36 °C。年均降水量为 420 mm。",
    "Results",
    ...Array.from(
      { length: 450 },
      (_, i) =>
        "Location " +
        (i + 1) +
        ". 统一口径记录测站数据。夜间气温距平为 −0.36 °C。年均降水量为 42 cm。 The sample size was 16. See Figure 1 for details [1].",
    ),
    "Figure 1. A simulated location",
    "References",
    "[1] Fictional example.",
  ].join("\n");
  await paper.locator('aside input[accept*=".pdf"]').setInputFiles({
    name: "synthetic.md",
    mimeType: "text/plain",
    buffer: Buffer.from(manuscript),
  });
  await paper.locator("#fast-search").waitFor();
  await paper.getByRole("button", { name: "全文检查", exact: true }).click();
  const audits = await paper.evaluate(async () => {
    const wall: number[] = [],
      engine: number[] = [];
    for (let n = 0; n < 15; n++) {
      const t = performance.now();
      document
        .querySelector<HTMLButtonElement>(".config-row .primary")!
        .click();
      await Promise.resolve();
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          obs.disconnect();
          reject(new Error("No audit response"));
        }, 10000);
        const obs = new MutationObserver(() => {
          const el = document.querySelector(".finding.result-check");
          if (el) {
            el.getBoundingClientRect();
            clearTimeout(timer);
            obs.disconnect();
            resolve();
          }
        });
        obs.observe(document.querySelector("main")!, {
          childList: true,
          subtree: true,
        });
      });
      wall.push(performance.now() - t);
      engine.push(
        Number(
          document
            .querySelector(".check-meta span")!
            .textContent!.match(/(\d+) ms/)![1],
        ),
      );
      if (document.querySelectorAll(".result-check").length !== 2)
        throw new Error("Unexpected audit count");
    }
    return { wall, engine };
  });
  const letters = await context.newPage();
  await letters.goto(url);
  const items = Array.from({ length: 500 }, (_, i) =>
    newItem({
      number: String(i + 1),
      reviewer: "Reviewer " + (1 + (i % 3)),
      comment: "Comment " + i + (i % 2 ? " on methods." : " on figures."),
      en: "Thank you. We revised the corresponding section in the manuscript.",
    }),
  );
  await letters.getByLabel("导入工作区").setInputFiles({
    name: "letters.citehorizon",
    mimeType: "application/json",
    buffer: Buffer.from(snapshot([], [], { ...emptyDesk(), items })),
  });
  await letters.locator(".review-item").first().waitFor();
  const boardTimes = await letters.evaluate(async () => {
    const elapsed: number[] = [];
    const input = document.querySelector<HTMLInputElement>(
      ".board-filters input",
    )!;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    for (let i = 0; i < 20; i++) {
      await new Promise(requestAnimationFrame);
      const word = i % 2 ? "methods" : "figures",
        t = performance.now();
      setter.call(input, word);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
      const hit = document.querySelector(".review-item")!;
      if (!hit.textContent?.includes(word)) throw new Error("Missing review");
      hit.getBoundingClientRect();
      elapsed.push(performance.now() - t);
    }
    return elapsed;
  });
  console.log(
    JSON.stringify({
      paperCharacters: manuscript.length,
      scanRuns: audits.wall.length,
      workerMedianMs: q(audits.engine, 0.5),
      clickToReportMedianMs: q(audits.wall, 0.5),
      clickToReportP95Ms: q(audits.wall, 0.95),
      reviewItems: items.length,
      filterMedianMs: q(boardTimes, 0.5),
      filterP95Ms: q(boardTimes, 0.95),
      browser: browser.version(),
      htmlBytes: readFileSync(file).length,
      fileToWelcomeMs: q(openingTimes, 0.5),
      workspaceBytes: fixture.length,
      restoreBrowserAutomationMs: +loadMs.toFixed(1),
      snippets: data.length,
      samples: durations.length,
      inputToLayoutMedianMs: q(durations, 0.5),
      inputToLayoutP95Ms: q(durations, 0.95),
    }),
  );
  await context.close();
} finally {
  await browser.close();
}
