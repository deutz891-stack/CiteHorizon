import type { Passage, Chunk, Evidence, Mode } from "./types";

// Index each PDF page separately so a citation never silently crosses pages.
export function splitPages(
  pages: Passage[],
  width = 840,
  overlap = 110,
): Passage[] {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(overlap) ||
    width < 2 ||
    overlap < 0 ||
    overlap >= width / 2
  )
    throw new RangeError("Invalid chunk window");
  const result: Passage[] = [];
  for (const { content, page } of pages) {
    const chars = Array.from(
      content.replace(/\r\n?/g, "\n").replace(/\0/g, "").trim(),
    );
    for (let start = 0; start < chars.length; ) {
      let end = Math.min(start + width, chars.length);
      if (end < chars.length) {
        const floor = start + Math.ceil(width * 0.62);
        for (let i = end - 1; i >= floor; i--) {
          if (
            /[。！？.!?\n]/u.test(chars[i]) ||
            (i < end - 40 && /\s/u.test(chars[i]))
          ) {
            end = i + 1;
            break;
          }
        }
      }
      const text = chars.slice(start, end).join("").trim();
      if (text) result.push({ content: text, page });
      if (end === chars.length) break;
      start = end - overlap;
    }
  }
  return result;
}

const ignored = new Set(
  "the a an or to and of is in on at it can for by as from with what which were are was how do did does about this that than".split(
    " ",
  ),
);
const common = new Set(
  "什么 哪些 如何 多少 是否 为什么 怎么 请问 介绍 根据 分别 有何 之间 资料 文档 的是 哪个".split(
    " ",
  ),
);

export function tokenize(text: string): string[] {
  const words: string[] = [];
  const normalized = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u200b-\u200d]/gu, "");
  for (const match of normalized.matchAll(
    /\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+/gu,
  )) {
    const term = match[0];
    if (!/^\p{Script=Han}/u.test(term)) {
      if (!ignored.has(term)) words.push(term);
      continue;
    }
    const chars = Array.from(term);
    if (chars.length === 1 && !/[的了和为与是有吗呢在对从按把]/u.test(term))
      words.push(term);
    for (let n = 1; n < chars.length; n++) {
      const pair = chars[n - 1] + chars[n];
      if (!common.has(pair)) words.push(pair);
    }
  }
  return words;
}

export function cosine(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let aa = 0,
    bb = 0,
    cross = 0;
  for (let i = 0; i < a.length; i++) {
    aa += a[i] * a[i];
    bb += b[i] * b[i];
    cross += a[i] * b[i];
  }
  return aa && bb ? cross / Math.sqrt(aa * bb) : 0;
}

type Entry = { chunk: Chunk; count: number };
type Match = { id: number; score: number };
type Found = { mode: Mode; sources: Evidence[] };

function short(chunk: Chunk): Evidence {
  const { name, docId, content, page, position } = chunk;
  return { name, docId, content, page, position };
}

// Posting lists use (row id, term frequency) pairs. Query cost follows matching
// terms. Per-document totals keep BM25 normalization local to the checked sources.
export class SearchIndex {
  private readonly rows: Entry[] = [];
  private readonly totals = new Map<string, { size: number; length: number }>();
  private readonly postings = new Map<string, number[]>();
  constructor(chunks: Chunk[] = []) {
    this.add(chunks);
  }

  get size() {
    return this.rows.length;
  }

  add(chunks: Chunk[]) {
    for (const chunk of chunks) {
      const terms = tokenize(chunk.content);
      const row = this.rows.push({ chunk, count: terms.length }) - 1;
      const stats = this.totals.get(chunk.docId) ?? { size: 0, length: 0 };
      stats.size++;
      stats.length += terms.length;
      this.totals.set(chunk.docId, stats);
      const freq = new Map<string, number>();
      for (const word of terms) freq.set(word, (freq.get(word) ?? 0) + 1);
      for (const [word, f] of freq) {
        const list = this.postings.get(word);
        if (list) list.push(row, f);
        else this.postings.set(word, [row, f]);
      }
    }
  }

  search(
    query: string,
    scope?: ReadonlySet<string>,
    limit = 8,
    vector?: number[],
  ): Found {
    const selected = (id: number) =>
      !scope || scope.has(this.rows[id].chunk.docId);
    let n = 0,
      length = 0;
    for (const [id, info] of this.totals) {
      if (scope && !scope.has(id)) continue;
      n += info.size;
      length += info.length;
    }
    const empty: Found = { mode: "bm25", sources: [] };
    if (!n || !query.trim() || limit <= 0) return empty;
    const exact = query.trim().match(/^(?:"([^"]+)"|“([^”]+)”)$/u);
    if (exact) {
      const needle = (exact[1] ?? exact[2])
        .trim()
        .normalize("NFKC")
        .toLowerCase();
      if (!needle) return empty;
      const sources: Evidence[] = [];
      for (const { chunk } of this.rows) {
        if (
          (!scope || scope.has(chunk.docId)) &&
          chunk.content.normalize("NFKC").toLowerCase().includes(needle)
        )
          sources.push(short(chunk));
        if (sources.length >= limit) break;
      }
      return { mode: "bm25", sources };
    }
    const avg = length / n || 1;
    const terms = [...new Set(tokenize(query))];
    const scores = new Map<number, number>();
    for (const term of terms) {
      let list = this.postings.get(term);
      if (terms.length === 1 && /^\p{Script=Han}$/u.test(term)) {
        list = [];
        for (let i = 0; i < this.rows.length; i++) {
          if (!selected(i)) continue;
          const str = this.rows[i].chunk.content;
          if (str.includes(term)) list.push(i, str.split(term).length - 1);
        }
      }
      if (!list) continue;
      let df = list.length / 2;
      if (scope && scope.size !== 0) {
        df = 0;
        for (let i = 0; i < list.length; i += 2) if (selected(list[i])) df++;
      }
      if (df === 0) continue;
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
      for (let i = 0; i < list.length; i += 2) {
        const id = list[i],
          f = list[i + 1];
        if (!selected(id)) continue;
        const increase =
          (idf * f * 2.5) /
          (f + 1.5 * (0.25 + (0.75 * this.rows[id].count) / avg));
        scores.set(id, (scores.get(id) ?? 0) + increase);
      }
    }
    const lexical: Match[] = Array.from(scores, ([id, score]) => ({
      id,
      score,
    }));
    const semantic: Match[] = [];
    let hybrid = false;
    if (vector?.length) {
      this.rows.forEach(({ chunk }, id) => {
        if (!selected(id) || chunk.vector?.length !== vector.length) return;
        hybrid = true;
        const score = cosine(vector, chunk.vector);
        if (score > 0.38) semantic.push({ id, score });
      });
    }
    const fused = new Map<number, number>();
    for (const group of [lexical, semantic]) {
      group
        .sort((a, b) => b.score - a.score || a.id - b.id)
        .slice(0, Math.max(40, limit))
        .forEach(({ id }, rank) => {
          fused.set(id, (fused.get(id) ?? 0) + 1 / (20 + rank));
        });
    }
    const ordered = [...fused.keys()].sort(
      (a, b) =>
        fused.get(b)! - fused.get(a)! ||
        (scores.get(b) ?? 0) - (scores.get(a) ?? 0) ||
        a - b,
    );
    const seen = new Set<string>();
    const diverse = ordered
      .filter((i) => {
        const id = this.rows[i].chunk.docId;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .slice(0, 3);
    const sources: Evidence[] = [];
    for (const i of [...new Set([...diverse, ...ordered])]) {
      const { chunk } = this.rows[i];
      if (
        !sources.some(
          (s) => s.docId === chunk.docId && s.position === chunk.position,
        )
      )
        sources.push(short(chunk));
      if (sources.length >= limit) break;
    }
    return { mode: hybrid ? "hybrid" : "bm25", sources };
  }
}

export function retrieve(
  chunks: Chunk[],
  query: string,
  vector?: number[],
  limit = 5,
) {
  return new SearchIndex(chunks).search(query, undefined, limit, vector);
}
