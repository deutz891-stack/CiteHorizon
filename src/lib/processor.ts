import { unzlibSync, unzipSync, strFromU8 } from "fflate";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { splitPages } from "./text";
import { formats, LIMIT, MAX_CHUNKS, type Passage } from "./types";

function decode(s: string) {
  const data = atob(s);
  const bytes = new Uint8Array(data.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = data.charCodeAt(i);
  return bytes;
}

function bundled(id: string) {
  const el = document.getElementById(id);
  if (!el?.textContent)
    throw new Error("缺少离线解析资源。请重新获取完整文件。");
  return unzlibSync(decode(el.textContent.trim()));
}

export function moduleUrl(id: string) {
  return URL.createObjectURL(
    new Blob([bundled(id).buffer as ArrayBuffer], { type: "text/javascript" }),
  );
}

let cmaps: Record<string, string> | undefined;
class LocalData {
  async fetch({ kind, filename }: { kind: string; filename: string }) {
    if (kind !== "cMapUrl") throw new Error("Only packed CMaps are available.");
    cmaps ??= JSON.parse(strFromU8(bundled("cmaps-data"))) as Record<
      string,
      string
    >;
    if (!Object.hasOwn(cmaps, filename)) throw new Error("Unknown map");
    return decode(cmaps[filename]);
  }
}

let loading: Promise<typeof import("pdfjs-dist")> | undefined;
async function pdfEngine() {
  const url = moduleUrl("pdf-data");
  try {
    const library = (await import(url)) as typeof import("pdfjs-dist");
    library.GlobalWorkerOptions.workerSrc = moduleUrl("worker-data");
    return library;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function pdfPages(data: Uint8Array): Promise<Passage[]> {
  const { getDocument } = await (loading ??= pdfEngine());
  const opts = {
    data,
    useSystemFonts: true,
    useWorkerFetch: false,
    BinaryDataFactory: LocalData,
    cMapPacked: true,
    disableFontFace: true,
    useWasm: false,
    verbosity: 0,
    enableXfa: false,
    isEvalSupported: false,
  };
  const task = getDocument(opts as Parameters<typeof getDocument>[0]);
  try {
    const pdf: PDFDocumentProxy = await task.promise;
    if (pdf.numPages > 250) throw new Error("PDF 超过 250 页，请拆分。");
    const pages: Passage[] = [];
    let length = 0;
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const blocks = await page.getTextContent();
      let text = "";
      for (const item of blocks.items) {
        if ("str" in item) text += item.str + (item.hasEOL ? "\n" : "");
      }
      length += text.length;
      if (length > 500000) throw new Error("文字超过 50 万字符，请拆分。");
      pages.push({
        page: n,
        content: text.replace(
          /(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu,
          "",
        ),
      });
      page.cleanup();
    }
    return pages;
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException")
      throw new Error("请导入不带密码的 PDF。");
    throw error;
  } finally {
    await task.destroy();
  }
}

export function wordText(bytes: Uint8Array) {
  // Extract only visible main-story text. No external resources or relationships are loaded.
  const file = "word/document.xml";
  let found = false;
  const entries = unzipSync(bytes, {
    filter(entry) {
      if (entry.name !== file) return false;
      if (found || entry.originalSize > 16 * 1024 * 1024)
        throw new Error("Word 正文过大或格式异常。");
      found = true;
      return true;
    },
  });
  if (!entries[file]) throw new Error("未找到 DOCX 正文。");
  const xml = strFromU8(entries[file]);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("不支持此类 XML 文件。");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("无法解析 DOCX 正文。");
  const lines: string[] = [];
  let lastRow: Element | null = null;
  let lastCell: Element | null = null;
  function ancestor(el: Element, name: string) {
    for (let node = el.parentElement; node; node = node.parentElement)
      if (node.localName === name) return node;
    return null;
  }
  for (const p of doc.getElementsByTagNameNS("*", "p")) {
    let line = "";
    for (const part of p.getElementsByTagNameNS("*", "*")) {
      if (part.localName === "t") line += part.textContent;
      else if (part.localName === "tab") line += " ";
      else if (part.localName === "br") line += "\n";
    }
    if (!line.trim()) continue;
    const row = ancestor(p, "tr"),
      cell = ancestor(p, "tc");
    if (row && row === lastRow)
      lines[lines.length - 1] +=
        (cell === lastCell ? " " : " | ") + line.trim();
    else lines.push(line.trim());
    lastRow = row;
    lastCell = cell;
  }
  return lines.join("\n");
}

export function validateFile(name: string, size: number) {
  if (!Number.isSafeInteger(size) || size < 1) throw new Error("文件为空。");
  if (size > LIMIT) throw new Error("单份资料请控制在 20 MiB 内。");
  if (!name || name.length > 240 || /[\/\\\x00-\x1f]/u.test(name))
    throw new Error("文件名无效。");
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (!name.includes(".") || !formats.includes(ext))
    throw new Error("支持 PDF、DOCX、TXT 和 Markdown。");
  return ext;
}

export async function extract(name: string, bytes: Uint8Array) {
  const ext = validateFile(name, bytes.byteLength);
  let pages: Passage[];
  if (ext === "pdf") {
    if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes("%PDF-"))
      throw new Error("文件头与 PDF 格式不符。");
    pages = await pdfPages(bytes);
  } else if (ext === "docx") {
    if (!(bytes[0] === 0x50 && bytes[1] === 0x4b))
      throw new Error("文件头与 DOCX 格式不符。");
    pages = [{ page: null, content: wordText(bytes) }];
  } else {
    let content = "";
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new Error("请用 UTF-8 编码保存文本。");
    }
    if (content.includes("\0")) throw new Error("请导入 UTF-8 纯文本。");
    pages = [{ page: null, content }];
  }
  if (pages.reduce((a, b) => a + b.content.length, 0) > 500000)
    throw new Error("文字超过 50 万字符，请拆分。");
  const parts = splitPages(pages);
  if (!parts.length) throw new Error("未找到文字。扫描件请先 OCR。");
  if (parts.length > MAX_CHUNKS)
    throw new Error("超过 600 个片段，请拆分文件。");
  return { parts, pages: ext === "pdf" ? pages.length : null };
}
