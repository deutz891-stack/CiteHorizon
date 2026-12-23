export type Doc = {
  id: string;
  name: string;
  size: number;
  pages: number | null;
  chunks: number;
  uploadedAt: string;
  indexed: boolean;
};
export type Passage = { page: number | null; content: string };
export type Chunk = Passage & {
  docId: string;
  name: string;
  position: number;
  vector?: number[];
};
export type Evidence = Omit<Chunk, "vector">;
export type Mode = "bm25" | "hybrid";
export type Status = {
  online: boolean;
  model: string;
  embed: string;
  generate: boolean;
  vectors: boolean;
};
export type ChatEvent =
  | { type: "sources"; sources: Evidence[]; mode: Mode }
  | { type: "token"; text: string }
  | { type: "done"; generated: boolean; note?: string };
export const LIMIT = 20 * 1024 * 1024;
export const MAX_CHUNKS = 600;
export const MAX_LIBRARY = 4000;
export const MAX_QUERY = 1200;
export const formats = ["pdf", "docx", "txt", "md"];
