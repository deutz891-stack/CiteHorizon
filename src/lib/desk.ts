import type { Evidence } from "./types";

export const states = ["待处理", "修改中", "待核查", "已完成"] as const;
export type Stage = (typeof states)[number];
export type Link = { docId: string; position: number; quote: string };
export type Item = {
  id: string;
  kind: "external" | "internal";
  round: number;
  reviewer: string;
  number: string;
  comment: string;
  stage: Stage;
  priority: boolean;
  zh: string;
  en: string;
  location: string;
  notes: string;
  before?: Link;
  after?: Link;
  check?: string;
  evidence?: (Link & { section: string; value: string })[];
};
export type Desk = { items: Item[]; rules: string; checked: string[] };
export function emptyDesk(): Desk {
  return { items: [], rules: "", checked: [] };
}
export const hasWork = (desk: Desk) =>
  !!(desk.items.length || desk.rules || desk.checked.length);
export function newItem(fields: Partial<Item> = {}): Item {
  return {
    id: crypto.randomUUID(),
    kind: "external",
    round: 1,
    reviewer: "审稿人 1",
    number: "1",
    comment: "",
    zh: "",
    en: "",
    location: "",
    notes: "",
    stage: "待处理",
    priority: false,
    ...fields,
  };
}
export function link(source: Evidence, quote = source.content): Link {
  return { docId: source.docId, position: source.position, quote };
}
export function detach(desk: Desk, id: string): Desk {
  const related = (key?: string) => key?.startsWith(id + "/");
  return {
    ...desk,
    checked: desk.checked.filter((k) => !related(k)),
    items: desk.items.map((row) => ({
      ...row,
      before: row.before?.docId === id ? undefined : row.before,
      after: row.after?.docId === id ? undefined : row.after,
      check: related(row.check) ? undefined : row.check,
      evidence: row.evidence?.filter((p) => p.docId !== id),
    })),
  };
}

export const maxItems = 500;
export const maxDeskBytes = 8 * 1024 * 1024;
export function validateDesk(
  input: unknown,
  textAt: (id: string, position: number) => string | undefined,
): Desk {
  const desk = input as Desk;
  function check(ok: unknown): asserts ok {
    if (!ok) throw new Error("审稿记录、核查标记或关联的原文无效。");
  }
  function str(t: unknown, size: number, required = false) {
    check(typeof t === "string" && t.length <= size && (!required || t.trim()));
    return t;
  }
  const ref = (p?: Link) => {
    if (p === undefined) return;
    check(p && Number.isSafeInteger(p.position) && p.position > 0);
    const docId = str(p.docId, 36, true),
      quote = str(p.quote, 1680, true);
    check(textAt(docId, p.position)?.includes(quote));
    return { docId, position: p.position, quote };
  };
  function checkKey(k: string) {
    check(
      typeof k === "string" &&
        /^[\da-f-]{36}\/[0-9a-z]{1,32}$/iu.test(k) &&
        textAt(k.slice(0, 36), 1),
    );
    return k;
  }
  check(desk && Array.isArray(desk.items) && Array.isArray(desk.checked));
  if (desk.items.length > maxItems)
    throw new Error("每个工作区最多保存 500 条意见。请按稿件或轮次拆分。");
  if (desk.checked.length > 4000)
    throw new Error("已达 4,000 条核查标记上限。");
  const ids = new Set<string>();
  const items = desk.items.map((i) => {
    check(
      i &&
        typeof i.id === "string" &&
        /^[\da-f-]{36}$/iu.test(i.id) &&
        !ids.has(i.id) &&
        ["external", "internal"].includes(i.kind) &&
        states.includes(i.stage) &&
        typeof i.priority === "boolean" &&
        Number.isInteger(i.round) &&
        i.round >= 1 &&
        i.round <= 99,
    );
    ids.add(i.id);
    check(
      i.evidence === undefined ||
        (i.kind === "internal" &&
          Array.isArray(i.evidence) &&
          i.evidence.length <= 8),
    );
    const evidence = i.evidence?.map((p) => {
      const data = ref(p);
      check(data);
      return {
        ...data,
        section: str(p.section, 60, true),
        value: str(p.value, 512, true),
      };
    });
    return {
      id: i.id,
      kind: i.kind,
      round: i.round,
      stage: i.stage,
      priority: i.priority,
      reviewer: str(i.reviewer, 80, true),
      number: str(i.number, 32, true),
      comment: str(i.comment, 12000, true),
      zh: str(i.zh, 16000),
      en: str(i.en, 16000),
      location: str(i.location, 1000),
      notes: str(i.notes, 4000),
      before: ref(i.before),
      after: ref(i.after),
      evidence,
      check: i.check === undefined ? undefined : checkKey(i.check),
    };
  });
  const clean = {
    items,
    rules: str(desk.rules, 1500),
    checked: [...new Set(desk.checked.map(checkKey))],
  };
  if (new TextEncoder().encode(JSON.stringify(clean)).byteLength > maxDeskBytes)
    throw new Error("审稿内容超过 8 MiB，请拆分工作区。");
  return clean;
}

export function numberFor(items: Item[], reviewer: string, round: number) {
  const used = new Set(
    items
      .filter((r) => r.round === round && r.reviewer === reviewer)
      .map((r) => r.number),
  );
  let n = 1;
  while (used.has(String(n))) n++;
  return String(n);
}

// Require an actual list delimiter. A line starting with 0.15 is still prose.
const reviewerHeading =
  /^(?:#{1,6}\s*)?(?:reviewer|referee|审稿人|评审专家|审稿专家)\s*(?:no\.?\s*|#\s*|第\s*)?(\d{1,3}|[一二三四五六七八九十]{1,3}|[A-Z]|[IVX]{1,5})(?:\s*(?:['’]s\s+)?(?:comments?|意见))?\s*(?:[:：]\s*(.*))?$/iu;
const numbered =
  /^(?:[-*•]\s*)?(?:(?:comment|point|question|意见|审稿意见|问题|建议|Q)\s*(?:no\.?\s*|#\s*)?)?(?:[（(](\d{1,3})[)）]|(\d{1,3})(?:\.(?!\d)|[:：、)）．]))\s*(.*)$/iu;
export type Incoming = Pick<Item, "reviewer" | "number" | "comment"> & {
  reply?: string;
};
export function parseComments(
  input: string,
  defaultReviewer: string,
): Incoming[] {
  if (input.length > 120000) throw new Error("请每次粘贴不超过 12 万字。");
  const found: Incoming[] = [];
  let reviewer = defaultReviewer.trim() || "审稿人 1",
    number = "",
    lines: string[] = [];
  const counters = new Map<string, number>();
  const flush = () => {
    const comment = lines.join("\n").trim();
    if (comment) {
      const n = (counters.get(reviewer) ?? 0) + 1;
      found.push({ reviewer, number: number || String(n), comment });
      counters.set(reviewer, Math.max(n, Number.parseInt(number, 10) || 0));
    }
    lines = [];
    number = "";
  };
  for (const source of input.replace(/\r\n?/gu, "\n").split("\n")) {
    let line = source.trim();
    // Headings are structural. Keep unrecognized prose intact for the import preview.
    if (
      /^(?:(?:major|minor|general|specific|detailed)\s+comments?|comments?\s+to\s+(?:the\s+)?authors?|主要意见|次要意见|具体意见|总体意见|主要问题|次要问题)\s*[:：]?$/iu.test(
        line,
      )
    ) {
      flush();
      continue;
    }
    const header = line
      .replace(/^\*\*([^\n]{1,160})\*\*$/u, "$1")
      .replace(
        /\s*[(（](?:(?:comments?|remarks?) (?:to|for) (?:the )?authors?|给作者的意见)[)）](?=\s*[:：]?\s*$)/iu,
        "",
      );
    const h = reviewerHeading.exec(header);
    if (h) {
      flush();
      reviewer =
        (/^(?:#{1,6}\s*)?(?:reviewer|referee)/iu.test(header)
          ? "Reviewer "
          : "审稿人 ") + h[1];
      line = h[2]?.trim() || "";
      if (!line) continue;
    }
    if (
      /^(?:handling\s+editor|editor(?:['’]s comments?)?|编辑(?:意见)?)\s*[:：]?$/iu.test(
        line,
      )
    ) {
      flush();
      reviewer = /editor/iu.test(line) ? "Editor" : "编辑";
      continue;
    }
    const subpoint =
      /^(?:(?:comment|point|question|意见|问题|Q)\s*#?\s*)?(\d{1,3}\.\d{1,3})[:：、)）]\s*(.*)$/iu.exec(
        line,
      );
    if (subpoint) {
      flush();
      number = subpoint[1];
      lines.push(subpoint[2]);
      continue;
    }
    const m = numbered.exec(line);
    const heading = /^(?:comment|question|意见|问题)\s*#?\s*(\d{1,3})$/iu.exec(
      line,
    );
    if (heading) {
      flush();
      number = heading[1];
      continue;
    }
    if (m) {
      flush();
      number = m[1] || m[2];
      line = m[3];
    } else if (/^[-*•]\s+/u.test(line)) {
      flush();
      line = line.replace(/^[-*•]\s+/u, "");
    }
    lines.push(line);
    if (found.length > maxItems)
      throw new Error("拆分后超过 500 条，请分批整理。");
  }
  flush();
  if (found.length > maxItems)
    throw new Error("拆分后超过 500 条，请分批整理。");
  return found;
}
export const duplicateKey = (r: Incoming, round: number) =>
  JSON.stringify([
    round,
    r.reviewer.trim().toLowerCase(),
    r.comment.replace(/\s+/gu, " ").trim(),
  ]);
export function prepareBatch(
  parsed: Incoming[],
  round: number,
  existing: Item[],
) {
  const keys = new Set(existing.map((r) => duplicateKey(r, r.round)));
  return parsed.map((r) => {
    const key = duplicateKey(r, round),
      duplicate = keys.has(key);
    keys.add(key);
    return { ...r, duplicate };
  });
}

/** A response letter has a different structure from an incoming list. Preserve
 * tables and citations after each answer, never count them as new questions. */
export function parseLetter(
  text: string,
  fallback: string,
  includeGeneral = false,
): Incoming[] {
  if (text.length > 500000)
    throw new Error("回复信超过 50 万字，请按审稿人拆分。");
  const rows: Incoming[] = [];
  let reviewer = fallback.trim() || "审稿人 1",
    current: Incoming | undefined;
  const reply =
    /^(?:(?:our |authors?['’]? )?(?:response|reply|answer)(?:\s+(?:to\s+)?(?:comment\s*)?#?\d+)?\s*[:：]|(?:作者)?(?:回复|答复)\s*[:：]|(?:we (?:sincerely |greatly )?(?:thank|appreciate)\b|thank you\b|感谢审稿|非常感谢))/iu;
  let answer = false,
    atHeading = false;
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim();
    if (!line) continue;
    const h = reviewerHeading.exec(line);
    if (h) {
      reviewer =
        (/reviewer|referee/iu.test(line) ? "Reviewer " : "审稿人 ") + h[1];
      current = undefined;
      answer = false;
      atHeading = true;
      if (!h[2]) continue;
    }
    const body = h?.[2] || line;
    const m = numbered.exec(body);
    if (
      m &&
      /\p{L}/u.test(m[3]) &&
      !/^\d+\.\s*\d{4}\b/u.test(body) &&
      !body.includes(" | ")
    ) {
      atHeading = false;
      current = { reviewer, number: m[1] || m[2], comment: m[3].trim() };
      rows.push(current);
      answer = false;
      continue;
    }
    if (!current && includeGeneral && atHeading && !reply.test(body)) {
      current = { reviewer, number: "General", comment: body };
      rows.push(current);
      atHeading = false;
      continue;
    }
    if (!current) continue;
    if (!answer && reply.test(body)) answer = true;
    if (answer)
      current.reply = (current.reply ? current.reply + "\n" : "") + body;
    else current.comment += "\n" + body;
  }
  if (!rows.length)
    throw new Error("未找到独立编号的意见。可取消回复信模式，或调整原文编号。");
  return rows;
}
