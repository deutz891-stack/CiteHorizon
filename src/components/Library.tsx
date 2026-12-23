import { useRef, useState } from "react";
import {
  Check,
  CloudUpload,
  FileText,
  BookOpen,
  FolderOpen,
  Layers,
  LoaderCircle,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { Source } from "@/lib/workspace";
import type { Doc, Status } from "@/lib/types";

type Props = {
  docs: Source[];
  selected: string[];
  select: (ids: string[]) => void;
  state?: Status;
  busy: boolean;
  activity: string;
  upload: (files: File[]) => void;
  remove: (d: Doc) => void;
  reindex: (d: Doc) => void;
  open: (d: Doc) => void;
  close: () => void;
};

export default function Library({
  docs,
  selected,
  select,
  busy,
  activity,
  state,
  upload,
  remove,
  reindex,
  open,
  close,
}: Props) {
  const [filter, setFilter] = useState("");
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const names = new Set<string>();
  const repeats = new Set<string>();
  for (const doc of docs) {
    if (names.has(doc.name)) repeats.add(doc.name);
    names.add(doc.name);
  }
  const rows = docs.filter((d) =>
    d.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const current = new Set(selected);
  const all = rows.every((d) => current.has(d.id));
  const toggle = (ids: string[], on: boolean) =>
    select(
      on
        ? [...new Set([...selected, ...ids])]
        : selected.filter((id) => !ids.includes(id)),
    );

  return (
    <>
      <div className="bar">
        <h2>
          <FolderOpen />
          资料库 <small>{docs.length}</small>
        </h2>
        <button aria-label="收起资料库" className="icon mobile" onClick={close}>
          <X />
        </button>
      </div>
      <input
        hidden
        multiple
        type="file"
        ref={file}
        accept=".pdf,.docx,.txt,.md"
        onChange={(e) => {
          upload(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <button
        className={`drop ${over ? "over" : ""}`}
        disabled={busy}
        onClick={() => file.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!busy) upload([...e.dataTransfer.files]);
        }}
      >
        {activity ? <LoaderCircle className="spin" /> : <CloudUpload />}
        <strong>{activity || "添加资料"}</strong>
        <span>
          {activity ? "正在更新本地索引" : "点击或拖入 · 每份 ≤ 20 MiB"}
        </span>
        {!activity && <span className="formats">PDF　 DOCX　 TXT　 MD</span>}
      </button>
      {docs.length > 0 ? (
        <>
          <label className="search">
            <Search />
            <input
              type="search"
              placeholder="查找资料"
              aria-label="查找资料"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
          <div className="bar group-header">
            <span>
              已选 {selected.length} / {docs.length}
            </span>
            <button
              className="link"
              disabled={busy || rows.length === 0}
              onClick={() =>
                toggle(
                  rows.map((d) => d.id),
                  !all,
                )
              }
            >
              {all ? "取消全选" : "全选"}
              {filter && "匹配项"}
            </button>
          </div>
          <div className="doc-list">
            {rows.length === 0 && <p className="subtle">没有同名资料</p>}
            {rows.map((d) => {
              const active = current.has(d.id);
              return (
                <div key={d.id} className={`doc ${active ? "active" : ""}`}>
                  <button
                    className="doc-select"
                    disabled={busy}
                    aria-pressed={active}
                    onClick={() => toggle([d.id], !active)}
                    title={d.name}
                  >
                    <span className="check">{active && <Check />}</span>
                    <span className="doc-info">
                      <strong>{d.name}</strong>
                      <small>
                        {repeats.has(d.name) && d.hash.slice(0, 8) + " · "}
                        {d.pages && `${d.pages} 页 · `}
                        {d.chunks} 个片段 ·{" "}
                        {d.indexed
                          ? "已向量化"
                          : d.name.split(".").pop()?.toUpperCase()}
                      </small>
                    </span>
                  </button>
                  <div className="row-actions">
                    <button
                      className="icon"
                      title="阅读原文"
                      aria-label={"阅读 " + d.name}
                      onClick={() => open(d)}
                    >
                      <BookOpen />
                    </button>
                    {state?.vectors && !d.indexed && (
                      <button
                        className="icon"
                        disabled={busy}
                        aria-label={"补建向量索引 " + d.name}
                        title="补建向量索引"
                        onClick={() => reindex(d)}
                      >
                        <Layers />
                      </button>
                    )}
                    <button
                      className="icon remove"
                      disabled={busy}
                      aria-label={"移除 " + d.name}
                      title="移除资料"
                      onClick={() => remove(d)}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="empty-list">
          <FileText />
          <strong>还没有资料</strong>
          <span>添加后，可在这里选择检索范围。</span>
        </div>
      )}
      <div className="library-foot">
        <Layers />
        {docs.reduce((n, d) => n + d.chunks, 0)} 个片段已索引
      </div>
    </>
  );
}
