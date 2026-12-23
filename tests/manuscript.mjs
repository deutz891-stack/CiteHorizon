import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { zipSync, strToU8, unzipSync, strFromU8 } from "fflate";

export async function checkManuscript({ blank, click, download, viewport }) {
  const p = await blank();
  const action = (name) => click(p, name);
  const button = (name) => p.getByRole("button", { name, exact: true });
  const label = (text) => p.getByLabel(text, { exact: true });
  const restore = async (page, raw) =>
    page.getByLabel("导入工作区").setInputFiles({
      name: "session.citehorizon",
      mimeType: "application/json",
      buffer: Buffer.from(raw),
    });
  async function layout(selector) {
    await viewport(p);
    for (const width of [320, 375, 590, 640, 761, 901, 1000, 1100, 1410]) {
      await p.setViewportSize({ width, height: 880 });
      const errors = await p.evaluate((sel) => {
        const bad = [];
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (
            r.width < 145 ||
            el.scrollWidth > el.clientWidth + 2 ||
            el.scrollHeight > el.clientHeight + 3 ||
            r.right > innerWidth
          )
            bad.push(el.className);
        }
        for (const el of document.querySelectorAll(
          ".title-row button,nav button",
        )) {
          const r = el.getBoundingClientRect();
          if (
            el.closest("dialog") ||
            document.querySelector("dialog[open]") ||
            !r.width ||
            r.y < 0 ||
            r.bottom > innerHeight
          )
            continue;
          const mid = document.elementFromPoint(
            r.x + r.width / 2,
            r.y + r.height / 2,
          );
          if (mid && !el.contains(mid)) bad.push(el.innerText + " hidden");
        }
        return bad;
      }, selector);
      assert.deepEqual(errors, [], "Bad layout at " + width + ": " + errors);
    }
  }
  await action("使用帮助");
  assert.match(
    await download(p, "MIT 许可证"),
    /MIT License[\s\S]+CiteHorizon contributors/u,
  );
  await action("关闭");
  await action("体验全文检查");
  await p.locator(".finding").first().waitFor();
  assert.equal(await p.locator(".result-check").count(), 6);
  assert.deepEqual(
    await p.locator(".finding").first().locator("mark").allTextContents(),
    ["+0.36 °C", "−0.36 °C"],
  );
  await layout(".finding,.sighting");
  await p.locator(".sighting").first().click();
  assert.match(
    await p.locator("dialog blockquote mark").innerText(),
    /\+0.36/u,
  );
  await action("关闭");
  const report = await download(p, "导出完整报告");
  for (const part of [
    "待核查（6）",
    "相符（5）",
    "420 mm",
    "42 cm",
    "LAI",
    "正负号不同",
  ])
    assert.ok(report.includes(part), part);
  await label("检查类别").selectOption({ label: "图表编号" });
  assert.equal(await p.locator(".finding").count(), 1);
  await label("检查类别").selectOption("");
  await button("转为返修任务").first().click();
  await label("内部备注（不导出）").fill("RESTRICTED-01234");
  await action("保存任务");
  await button("标为已核查").first().click();
  assert.equal(await p.locator(".result-check").count(), 5);
  await p
    .locator(".report-filters button")
    .filter({ hasText: "已核查" })
    .click();
  assert.equal(await p.locator(".result-checked").count(), 1);
  await action("审稿意见");
  await action("批量导入");
  await action("填入虚构示例");
  const comments = await p.locator("dialog textarea").inputValue();
  assert.equal(await p.locator(".batch-list label").count(), 4);
  await action("导入 4 条意见");
  assert.equal(await p.locator(".review-item").count(), 5);
  await layout(".review-item,.status-overview,.board-filters");
  await action("批量导入");
  await p.locator("dialog textarea").fill(comments);
  assert.equal(await button("导入 0 条意见").isDisabled(), true);
  await action("取消");
  await label("按审稿人筛选").selectOption({ label: "Reviewer 1" });
  assert.equal(await p.locator(".review-item").count(), 2);
  await button("编辑").first().click();
  await label("中文回复").fill("已核对作者记录。");
  await label("英文回复").fill("We checked the sign & data.");
  await label("内部备注（不导出）").fill("PRIVATE-56789");
  await label("修改位置").fill("Abstract, line 8");
  await label("状态").selectOption({ label: "已完成" });
  await viewport(p);
  await action("保存意见");
  await label("搜索意见").fill("sign & data");
  assert.equal(await p.locator(".review-item").count(), 1);
  await action("导出回复表");
  await label("回复语言").selectOption("en");
  const md = await download(p, "Markdown");
  assert.match(md, /Working draft/u);
  assert.match(md, /We checked the sign & data/u);
  assert.match(md, /How many monitoring stations/u);
  const event = p.waitForEvent("download");
  await action("Word 回复表");
  const doc = await event;
  const parts = unzipSync(readFileSync(await doc.path()));
  const word = strFromU8(parts["word/document.xml"]);
  assert.equal(word.split("<w:tbl>").length - 1, 4);
  assert.ok(word.includes("sign &amp; data"));
  for (const file of [word, md])
    for (const secret of [
      "PRIVATE-56789",
      "RESTRICTED-01234",
      "正负号不同",
      "已核对作者记录",
      "全文自查",
    ])
      assert.ok(!file.includes(secret));
  await action("关闭");
  await action("双稿核对");
  await action("体验双稿核对");
  await button("关联审稿意见").first().click();
  await p.locator("dialog select").first().selectOption({ index: 2 });
  assert.equal(
    await label("英文回复").inputValue(),
    "We checked the sign & data.",
  );
  await action("保存意见");
  await action("审稿意见");
  const external = p
    .locator(".review-item")
    .filter({ hasText: "Abstract, line 8" });
  assert.equal(await external.locator(".ref-link").count(), 2);
  await external.locator(".ref-link").last().click();
  assert.match(
    await p.locator("dialog blockquote mark").innerText(),
    /−0.36 °C/u,
  );
  await action("关闭");
  await action("保存工作区");
  const raw = await download(p, "下载工作区");
  const session = JSON.parse(raw);
  assert.equal(session.version, 2);
  assert.equal(session.desk.items.length, 5);
  assert.equal(session.desk.checked.length, 1);
  assert.equal(session.desk.items[1].notes, "PRIVATE-56789");
  await p.close();
  const restored = await blank();
  await restore(restored, raw);
  await restored.locator("#fast-search").waitFor();
  await click(restored, "全文检查");
  await click(restored, "开始检查");
  await restored.locator(".finding").first().waitFor();
  assert.equal(await restored.locator(".result-check").count(), 5);
  await click(restored, "审稿意见");
  assert.equal(await restored.locator(".ref-link").count(), 4);
  await click(restored, "移除 雾湾河口观测 · 修订稿.txt");
  await click(restored, "确认移除");
  assert.equal(await restored.locator(".ref-link").count(), 3);
  await restored.locator(".review-item").nth(1).getByText("编辑").click();
  assert.equal(
    await restored.getByLabel("英文回复").inputValue(),
    "We checked the sign & data.",
  );
  await click(restored, "删除");
  assert.equal(await restored.locator(".review-item").count(), 4);
  await restored.close();
  console.log(
    "PASS offline worker, responsive cards, task links, save/restore, paired evidence and private Word/Markdown export",
  );

  const letter = await blank();
  await click(letter, "体验审稿意见");
  await click(letter, "导入 4 条意见");
  await click(letter, "保存工作区");
  const letterFile = await download(letter, "下载工作区");
  await letter.close();
  const restoredLetter = await blank();
  await restore(restoredLetter, letterFile);
  await restoredLetter.locator(".review-item").first().waitFor();
  assert.equal(await restoredLetter.locator(".review-item").count(), 4);
  await restoredLetter.close();

  const q = await blank();
  const field = q.locator('aside input[accept*=".pdf"]');
  const table =
    '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Depth (cm)</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>42</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
  await field.setInputFiles([
    {
      name: "paper.md",
      mimeType: "text/plain",
      buffer: Buffer.from("摘要\n径流深为 420 mm。"),
    },
    {
      name: "table.docx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: Buffer.from(zipSync({ "word/document.xml": strToU8(table) })),
    },
  ]);
  await q.locator(".doc-info").nth(1).waitFor();
  await click(q, "全文检查");
  await click(q, "范围与指标");
  await q.locator(".scope-docs input").first().check();
  await q.locator(".config-detail textarea").fill("径流深 = Depth");
  await click(q, "开始检查");
  await q.locator(".finding").first().waitFor();
  assert.match(await q.locator(".finding").first().innerText(), /换算后相同/u);
  await click(q, "审稿意见");
  await click(q, "新增意见");
  await q.getByLabel("原始意见").fill("Please check the units.");
  await q.getByText("关联原句", { exact: true }).first().click();
  await q.getByLabel("修改前搜索").fill("径流深");
  await click(q, "使用整个片段");
  await click(q, "保存意见");
  assert.match(await q.locator(".ref-link").innerText(), /420 mm/u);
  await q.close();
  console.log(
    "PASS reviewer-only workspace, user aliases, DOCX table cells and manual excerpts",
  );
}
