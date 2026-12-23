import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { MAX_LIBRARY, type Chunk, type Doc, type Passage } from "./types";

import { detach, emptyDesk, validateDesk, type Desk } from "./desk";
export class InputError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function connect() {
  const directory = path.resolve(process.env.CITEHORIZON_DATA_DIR || ".data");
  const rel = path.relative(path.resolve("public"), directory);
  if (
    !rel ||
    (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel))
  )
    throw new Error("Choose an index path outside public/");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(directory, "citehorizon.sqlite"));
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA foreign_keys=ON;
    PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS docs (
      id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      size INTEGER NOT NULL, pages INTEGER, chunks INTEGER NOT NULL,
      uploadedAt TEXT NOT NULL, model TEXT
    );
    CREATE TABLE IF NOT EXISTS chunks (
      docId TEXT NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
      position INTEGER NOT NULL, page INTEGER, content TEXT NOT NULL, vector BLOB,
      PRIMARY KEY (docId, position)
    );
    CREATE TABLE IF NOT EXISTS desk (
      id INTEGER PRIMARY KEY CHECK (id=1), revision INTEGER NOT NULL, value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pins (
      docId TEXT NOT NULL, position INTEGER NOT NULL, note TEXT NOT NULL,
      PRIMARY KEY (docId, position), FOREIGN KEY(docId,position) REFERENCES chunks(docId,position) ON DELETE CASCADE
    );
  `);
  return db;
}

// Never hold a DB connection across a network request.
function access<T>(write: boolean, fn: (db: DatabaseSync) => T): T {
  const db = connect();
  try {
    if (write) db.exec("BEGIN IMMEDIATE");
    const result = fn(db);
    if (write) db.exec("COMMIT");
    return result;
  } finally {
    db.close(); // Closing rolls back unfinished transactions.
  }
}

export function listDocuments(model: string): (Doc & { hash: string })[] {
  return access(false, (db) =>
    db
      .prepare(
        `
    SELECT id, hash, name, pages, size, chunks, uploadedAt, model = ? AS indexed
    FROM docs ORDER BY uploadedAt DESC, rowid DESC
  `,
      )
      .all(model)
      .map((d) => ({ ...d, indexed: !!d.indexed }) as Doc & { hash: string }),
  );
}

export function findDuplicate(hash: string) {
  return access(
    false,
    (db) =>
      db.prepare("SELECT id FROM docs WHERE hash=?").get(hash)?.id as
        | string
        | undefined,
  );
}

type NewDoc = Pick<Doc, "name" | "size" | "pages"> & {
  hash: string;
  parts: Passage[];
};

export function saveDocument(doc: NewDoc, model: string, vectors?: number[][]) {
  return access(true, (db) => {
    const existing = db
      .prepare("SELECT id FROM docs WHERE hash=?")
      .get(doc.hash);
    if (existing) return { id: String(existing.id), duplicate: true };
    if (!doc.parts.length) throw new InputError("没有可索引的文字。");
    if (vectors && vectors.length !== doc.parts.length)
      throw new Error("Invalid embedding count");
    const total = Number(
      db.prepare("SELECT COUNT(*) AS n FROM chunks").get()?.n,
    );
    if (total + doc.parts.length > MAX_LIBRARY)
      throw new InputError(
        `本地索引最多容纳 ${MAX_LIBRARY} 个片段，请先移除部分资料。`,
        413,
      );
    const id = randomUUID();
    db.prepare("INSERT INTO docs VALUES (?,?,?,?,?,?,?,?)").run(
      id,
      doc.hash,
      doc.name,
      doc.size,
      doc.pages,
      doc.parts.length,
      new Date().toISOString(),
      vectors ? model : null,
    );
    const insert = db.prepare("INSERT INTO chunks VALUES (?,?,?,?,?)");
    doc.parts.forEach((part, i) =>
      insert.run(
        id,
        i + 1,
        part.page,
        part.content,
        vectors ? Buffer.from(new Float32Array(vectors[i]).buffer) : null,
      ),
    );
    return { id, duplicate: false };
  });
}

export function readChunks(ids: string[], model: string): Chunk[] {
  if (!ids.length) return [];
  return access(false, (db) =>
    db
      .prepare(
        `
    SELECT d.id AS docId, d.name, c.position, c.page, c.content,
           CASE WHEN d.model = ? THEN c.vector END AS vector
    FROM chunks c JOIN docs d ON d.id=c.docId
    WHERE d.id IN (${ids.map(() => "?").join(",")}) ORDER BY d.rowid, c.position
  `,
      )
      .all(model, ...ids)
      .map((r) => {
        const bytes = r.vector as Uint8Array | null;
        return {
          docId: String(r.docId),
          name: String(r.name),
          position: Number(r.position),
          page: r.page === null ? null : Number(r.page),
          content: String(r.content),
          vector: bytes
            ? Array.from(new Float32Array(Uint8Array.from(bytes).buffer))
            : undefined,
        };
      }),
  );
}

export function replaceVectors(id: string, model: string, vectors: number[][]) {
  return access(true, (db) => {
    const doc = db.prepare("SELECT chunks FROM docs WHERE id=?").get(id);
    if (!doc) throw new InputError("资料已移除。", 404);
    if (vectors.length !== Number(doc.chunks))
      throw new Error("Invalid embedding count");
    const update = db.prepare(
      "UPDATE chunks SET vector=? WHERE docId=? AND position=?",
    );
    vectors.forEach((v, i) =>
      update.run(Buffer.from(new Float32Array(v).buffer), id, i + 1),
    );
    db.prepare("UPDATE docs SET model=? WHERE id=?").run(model, id);
  });
}

export function readPins() {
  return access(false, (db) =>
    db.prepare("SELECT docId,position,note FROM pins ORDER BY rowid").all(),
  );
}
export function writePins(
  pins: { docId: string; position: number; note: string }[],
) {
  access(true, (db) => {
    db.exec("DELETE FROM pins");
    const insert = db.prepare(
      "INSERT INTO pins(docId,position,note) VALUES (?,?,?)",
    );
    for (const p of pins) insert.run(p.docId, p.position, p.note);
  });
}

function getDesk(db: DatabaseSync) {
  const row = db.prepare("SELECT revision,value FROM desk WHERE id=1").get();
  return row
    ? {
        desk: JSON.parse(String(row.value)) as Desk,
        revision: Number(row.revision),
      }
    : { desk: emptyDesk(), revision: 0 };
}
export function readDesk() {
  return access(false, getDesk);
}
function putDesk(db: DatabaseSync, desk: Desk, revision: number) {
  db.prepare(
    "INSERT OR REPLACE INTO desk(id,revision,value) VALUES(1,?,?)",
  ).run(revision + 1, JSON.stringify(desk));
  return revision + 1;
}
function sameVersion(found: number, expected: unknown) {
  if (found !== expected)
    throw new InputError(
      "本机审稿记录已在其他页面更改，请先备份本页内容，再刷新核对。",
      409,
    );
}
export function writeDesk(raw: unknown, expected: unknown) {
  return access(true, (db) => {
    const { revision } = getDesk(db);
    sameVersion(revision, expected);
    const part = db.prepare(
      "SELECT content FROM chunks WHERE docId=? AND position=?",
    );
    let next: Desk;
    try {
      next = validateDesk(
        raw,
        (id, pos) => part.get(id, pos)?.content as string | undefined,
      );
    } catch {
      throw new InputError("审稿内容或来源已失效，请核对资料和内容长度。");
    }
    return putDesk(db, next, revision);
  });
}
export function deleteDocument(id: string, expected?: number) {
  return access(true, (db) => {
    const { desk, revision } = getDesk(db);
    if (expected !== undefined || revision > 0) sameVersion(revision, expected);
    if (Number(db.prepare("DELETE FROM docs WHERE id=?").run(id).changes) !== 1)
      return;
    const next = detach(desk, id);
    return {
      deleted: true,
      revision:
        JSON.stringify(next) === JSON.stringify(desk)
          ? revision
          : putDesk(db, next, revision),
    };
  });
}
