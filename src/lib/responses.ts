import { strToU8, zipSync } from "fflate";
import type { Item } from "./desk";
import { literal } from "./export";
export type Options = {
  locale: "zh" | "en" | "both";
  round: number;
  excerpts: boolean;
  title: string;
};
type Row = [string, string];
export type Sheet = {
  title: string;
  manuscript: string;
  warning: string;
  groups: { heading: string; entries: { heading: string; rows: Row[] }[] }[];
  count: number;
  missing: number;
};
export function responseSheet(items: Item[], options: Options): Sheet {
  const { locale, round, excerpts } = options;
  const t = (zh: string, en: string) =>
    locale === "zh" ? zh : locale === "en" ? en : zh + " / " + en;
  const series = new Map<string, Sheet["groups"][number]>();
  let missing = 0,
    count = 0;
  for (const item of items) {
    if (item.kind !== "external" || (round !== 0 && item.round !== round))
      continue;
    count++;
    const key = JSON.stringify([item.round, item.reviewer]);
    const reviewer =
      locale === "en"
        ? item.reviewer
            .replace(/^审稿人\s*/u, "Reviewer ")
            .replace(/^编辑$/u, "Editor")
        : item.reviewer;
    const group = series.get(key) ?? {
      heading:
        t("第 " + item.round + " 轮", "Round " + item.round) + " · " + reviewer,
      entries: [],
    };
    const rows: Row[] = [[t("原意见", "Comment"), item.comment]];
    const zh = item.zh.trim(),
      en = item.en.trim();
    if (locale !== "en") rows.push(["作者回复", zh || "［待填写］"]);
    if (locale !== "zh") rows.push(["Response", en || "[To be completed]"]);
    if (
      (!item.location.trim() && (!excerpts || !item.after)) ||
      (locale !== "zh" && !en) ||
      (locale !== "en" && !zh) ||
      item.stage !== "已完成"
    )
      missing++;
    if (item.location.trim())
      rows.push([t("修改位置", "Location"), item.location.trim()]);
    if (excerpts && item.before)
      rows.push([t("修改前", "Before"), item.before.quote]);
    if (excerpts && item.after)
      rows.push([t("修改后", "After"), item.after.quote]);
    group.entries.push({
      heading: t("意见", "Comment") + " " + item.number,
      rows,
    });
    series.set(key, group);
  }
  const warning = missing
    ? t(
        "工作草稿，仍有 " + missing + " 条需要确认回复、修改位置或状态。",
        "Working draft. Review the response, location or status of " +
          missing +
          " item" +
          (missing === 1 ? "" : "s") +
          ".",
      )
    : "";
  return {
    title: t("审稿意见回复", "Response to reviewers"),
    manuscript: options.title.trim(),
    warning,
    groups: [...series.values()],
    count,
    missing,
  };
}
export function responseMarkdown(sheet: Sheet) {
  const lines = ["# " + sheet.title];
  if (sheet.manuscript) lines.push(literal(sheet.manuscript));
  if (sheet.warning) lines.push("**" + sheet.warning + "**");
  for (const group of sheet.groups) {
    lines.push("## " + literal(group.heading));
    for (const item of group.entries) {
      lines.push("### " + literal(item.heading));
      for (const [name, body] of item.rows)
        lines.push("**" + name + "**", literal(body).replace(/\n/gu, "  \n"));
    }
  }
  return lines.join("\n\n") + "\n";
}

// Small, editable OOXML package. No external relationships, macros or author metadata.
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const rel =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
function xml(raw: string) {
  return raw
    .toWellFormed()
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/gu, "")
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;");
}
function paragraph(text: string, style = "Normal", keep = false) {
  const content = xml(text)
    .split(/\r\n?|\n/gu)
    .map((line) => '<w:t xml:space="preserve">' + line + "</w:t>")
    .join("<w:br/>");
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/>${keep ? "<w:keepNext/>" : ""}</w:pPr><w:r>${content}</w:r></w:p>`;
}
const tabWidth = 9360,
  labelWidth = 1910;
function cell(text: string, label: boolean, keep: boolean) {
  return `<w:tc><w:tcPr><w:tcW w:w="${label ? labelWidth : tabWidth - labelWidth}" w:type="dxa"/>${label ? '<w:shd w:val="clear" w:fill="EEF3F4"/>' : ""}<w:vAlign w:val="top"/></w:tcPr>${paragraph(text, label ? "Label" : "Entry", keep)}</w:tc>`;
}
function table(rows: Row[]) {
  const border = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((side) => `<w:${side} w:val="single" w:sz="5" w:color="C5D0D4"/>`)
    .join("");
  const margins = ["top", "left", "bottom", "right"]
    .map(
      (side) =>
        `<w:${side} w:w="${side === "top" || side === "bottom" ? 95 : 135}" w:type="dxa"/>`,
    )
    .join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="${tabWidth}" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar>${margins}</w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="${labelWidth}"/><w:gridCol w:w="${tabWidth - labelWidth}"/></w:tblGrid>${rows
    .map(([title, body], i) => {
      const keep =
        i < rows.length - 1 && body.length < 250 && rows[i + 1][1].length < 250;
      return (
        "<w:tr>" + cell(title, true, keep) + cell(body, false, keep) + "</w:tr>"
      );
    })
    .join("")}</w:tbl>`;
}
function style(
  id: string,
  size: number,
  bold: boolean,
  before: number,
  after: number,
  level?: number,
) {
  const base = id === "Normal" ? "" : '<w:basedOn w:val="Normal"/>';
  return `<w:style w:type="paragraph" w:styleId="${id}"${id === "Normal" ? ' w:default="1"' : ""}><w:name w:val="${id.replace("Heading", "heading ")}"/>${base}<w:qFormat/><w:pPr>${level !== undefined || id === "Title" ? "<w:keepNext/><w:keepLines/>" : ""}<w:widowControl/><w:spacing w:before="${before}" w:after="${after}" w:line="264" w:lineRule="auto"/>${level !== undefined ? `<w:outlineLvl w:val="${level}"/>` : ""}</w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体" w:cs="Times New Roman"/>${bold ? "<w:b/>" : ""}<w:color w:val="000000"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
}
export function responseDocx(sheet: Sheet) {
  const body = [paragraph(sheet.title, "Title")];
  if (sheet.manuscript) body.push(paragraph(sheet.manuscript, "Normal", true));
  if (sheet.warning) body.push(paragraph(sheet.warning));
  for (const group of sheet.groups) {
    body.push(paragraph(group.heading, "Heading1"));
    for (const item of group.entries)
      body.push(paragraph(item.heading, "Heading2"), table(item.rows));
  }
  const parts: Record<string, Uint8Array> = {};
  function add(path: string, content: string) {
    parts[path] = strToU8(declaration + content);
  }
  add(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
  );
  const relationship = (type: string, target: string) =>
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`;
  add("_rels/.rels", relationship("officeDocument", "word/document.xml"));
  add("word/_rels/document.xml.rels", relationship("styles", "styles.xml"));
  add(
    "word/styles.xml",
    `<w:styles xmlns:w="${w}">${style("Normal", 24, false, 0, 120) + style("Title", 38, true, 0, 160) + style("Heading1", 30, true, 240, 100, 0) + style("Heading2", 26, true, 180, 100, 1) + style("Label", 23, true, 0, 0) + style("Entry", 24, false, 0, 0)}</w:styles>`,
  );
  add(
    "word/document.xml",
    `<w:document xmlns:w="${w}"><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  );
  return zipSync(parts, { level: 4 }).buffer as ArrayBuffer;
}
