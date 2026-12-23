import {
  MAX_CHUNKS,
  MAX_LIBRARY,
  LIMIT,
  formats,
  type Doc,
  type Evidence,
  type Passage,
} from "./types";
import { SearchIndex } from "./text";
import { emptyDesk, validateDesk, type Desk } from "./desk";

export type Source = Doc & { hash: string; parts: Passage[] };
export type Pin = { docId: string; position: number; note: string };
export const KEYWORD_STATUS = {
  model: "",
  embed: "",
  online: false,
  generate: false,
  vectors: false,
};
export function toEvidence(source: Source, position: number): Evidence {
  const part = source.parts[position - 1];
  if (!part) throw new Error("没有找到这条原文。");
  return {
    docId: source.id,
    name: source.name,
    position,
    page: part.page,
    content: part.content,
  };
}
export function pieces(source: Source) {
  return source.parts.map((_, i) => toEvidence(source, i + 1));
}
export function idFor(ref: { docId: string; position: number }) {
  return ref.docId + "/" + ref.position;
}

export function validateSource(value: unknown): Source {
  const s = value as Source;
  if (
    !s ||
    typeof s.name !== "string" ||
    !s.name ||
    s.name.length > 240 ||
    /[\\/\x00-\x1f]/u.test(s.name) ||
    !s.name.includes(".") ||
    !formats.includes(s.name.split(".").pop()!.toLowerCase()) ||
    typeof s.id !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(s.id) ||
    typeof s.hash !== "string" ||
    !/^[a-f0-9]{64}$/.test(s.hash) ||
    !Number.isSafeInteger(s.size) ||
    s.size < 1 ||
    s.size > LIMIT ||
    typeof s.uploadedAt !== "string" ||
    s.uploadedAt.length > 40 ||
    !Number.isFinite(Date.parse(s.uploadedAt)) ||
    !Array.isArray(s.parts) ||
    !s.parts.length ||
    s.parts.length > MAX_CHUNKS ||
    !(
      s.pages === null ||
      (Number.isSafeInteger(s.pages) && s.pages >= 1 && s.pages <= 250)
    )
  )
    throw new Error("资料信息无效，请重新导入。");
  const parts = s.parts.map((p: Passage) => {
    if (
      !p ||
      typeof p.content !== "string" ||
      !p.content.trim() ||
      Array.from(p.content).length > 840 ||
      !(s.pages === null
        ? p.page === null
        : p.page !== null &&
          Number.isSafeInteger(p.page) &&
          p.page >= 1 &&
          p.page <= s.pages)
    )
      throw new Error("原文片段格式无效。");
    return { page: p.page, content: p.content };
  });
  return {
    id: s.id,
    name: s.name,
    parts,
    hash: s.hash,
    size: s.size,
    pages: s.pages,
    chunks: parts.length,
    uploadedAt: s.uploadedAt,
    indexed: s.indexed === true,
  };
}

export class Collection {
  private readonly sources = new Map<string, Source>();
  readonly index = new SearchIndex();
  constructor(docs: Source[] = []) {
    for (const d of docs) this.add(d);
  }
  get docs() {
    return Array.from(this.sources.values());
  }
  get(id: string) {
    return this.sources.get(id);
  }
  findHash(hash: string) {
    return this.docs.find((d) => d.hash === hash);
  }
  add(s: Source) {
    const source = validateSource(s);
    if (this.sources.has(source.id) || this.findHash(source.hash))
      throw new Error("资料重复。");
    if (this.index.size + source.parts.length > MAX_LIBRARY)
      throw new Error("资料库最多可容纳 4,000 个片段。");
    this.sources.set(source.id, source);
    this.index.add(pieces(source));
    return source;
  }
}

export function snapshot(
  docs: Source[],
  pins: Pin[],
  desk: Desk = emptyDesk(),
) {
  return JSON.stringify({
    app: "CiteHorizon",
    version: 2,
    desk,
    sources: docs.map((s) => ({ ...s, indexed: false })),
    pins,
  });
}
export function restore(text: string) {
  const obj = JSON.parse(text);
  if (
    obj?.app !== "CiteHorizon" ||
    ![1, 2].includes(obj.version) ||
    !Array.isArray(obj.sources) ||
    !Array.isArray(obj.pins) ||
    obj.sources.length > MAX_LIBRARY ||
    obj.pins.length > MAX_LIBRARY
  )
    throw new Error("请选择天衡工作区文件。");
  const shelf = new Collection(obj.sources);
  for (const source of shelf.docs) source.indexed = false;
  const existing = new Set<string>();
  const pins: Pin[] = obj.pins.map((p: Pin) => {
    if (
      !p ||
      typeof p.docId !== "string" ||
      !Number.isSafeInteger(p.position) ||
      !shelf.get(p.docId)?.parts[p.position - 1] ||
      typeof p.note !== "string" ||
      p.note.length > 1000 ||
      existing.has(idFor(p))
    )
      throw new Error("工作区中的摘录无效。");
    existing.add(idFor(p));
    return { docId: p.docId, position: p.position, note: p.note };
  });
  const desk =
    obj.version === 1
      ? emptyDesk()
      : validateDesk(
          obj.desk,
          (id, pos) => shelf.get(id)?.parts[pos - 1]?.content,
        );
  return { shelf, pins, desk };
}
