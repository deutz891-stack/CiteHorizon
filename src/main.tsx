import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Bookmark,
  CircleHelp,
  Columns2,
  Download,
  FileText,
  HardDrive,
  PanelLeft,
  ScanSearch,
  MessagesSquare,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { unzlibSync, strFromU8 } from "fflate";
import { useLibrary } from "./hooks";
import { connected } from "./lib/bridge";
import { demo, examplePaper } from "./lib/demo";
import { Audit } from "./components/Audit";
import { Board } from "./components/Board";
import { ItemEditor, makeItem, type Editing } from "./components/ItemEditor";
import { link, newItem, numberFor, hasWork, type Item } from "./lib/desk";
import type { AuditReport, Finding } from "./lib/audit-model";
import type { Pair } from "./lib/compare";
import { save } from "./lib/export";
import { idFor, toEvidence } from "./lib/workspace";
import { type Doc, type Evidence } from "./lib/types";
import Library from "./components/Library";
import Welcome, { Mark } from "./components/Welcome";
import { Dialog, ModelInfo } from "./components/Dialogs";
import Review from "./components/Review";
import { Research, EvidenceBox, Reader } from "./components/Research";
import "./style.css";

type Tab = "search" | "review" | "audit" | "board" | "evidence";
type Modal =
  | "help"
  | "clear"
  | "status"
  | "save"
  | { source: Evidence; focus?: string }
  | { target: Doc };

function notices(license = false) {
  const bytes = Uint8Array.from(
    atob(
      document
        .getElementById(license ? "license" : "third-party")!
        .textContent!.trim(),
    ),
    (c) => c.charCodeAt(0),
  );
  save(
    license ? "LICENSE.txt" : "THIRD_PARTY_NOTICES.txt",
    strFromU8(unzlibSync(bytes)),
    "text/plain",
  );
}
function App() {
  const data = useLibrary();
  const { docs, selected, select, status, busy, notes, notice, notify } = data;
  const [tab, setTab] = useState<Tab>("search");
  const [modal, setModal] = useState<Modal>();
  const [editing, setEditing] = useState<Editing>();
  const [report, setReport] = useState<AuditReport>();
  const [auto, setAuto] = useState("");
  const [demoBatch, setDemoBatch] = useState(false);
  const canSave = !!docs.length || hasWork(data.desk);
  const attach = (pair: Pair) =>
    setEditing({
      item: makeItem(data.desk.items),
      pair: {
        before: pair.a ? link(pair.a.source, pair.a.line) : undefined,
        after: pair.b ? link(pair.b.source, pair.b.line) : undefined,
      },
    });
  const task = (row: Finding, existing?: Item) => {
    if (existing) {
      setEditing({ item: existing });
      return;
    }
    const evidence = row.places
      .slice(0, 8)
      .map(({ docId, position, quote, section, value }) => ({
        docId,
        position,
        quote,
        section,
        value,
      }));
    const reviewer = "全文自查",
      round = Math.max(1, ...data.desk.items.map((i) => i.round));
    setEditing({
      item: newItem({
        kind: "internal",
        reviewer,
        round,
        number: numberFor(data.desk.items, reviewer, round),
        check: row.key,
        evidence,
        comment:
          row.label +
          " · " +
          row.reason +
          "（" +
          row.places
            .slice(0, 4)
            .map((p) => p.value)
            .join(" / ") +
          (row.total > 4 ? " 等" : "") +
          "）",
        priority: row.reason === "正负号不同",
      }),
    });
  };
  const [drawer, setDrawer] = useState(false);
  const [query, setQuery] = useState("");
  const workspace = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const show = (source: Evidence, focus?: string) =>
    setModal({ source, focus });
  const active = useMemo(() => {
    const byId = new Map(docs.map((d) => [d.id, d]));
    return selected.map((id) => byId.get(id)).filter((d) => d !== undefined);
  }, [docs, selected]);
  const pins = {
    keys: new Set(notes.map(idFor)),
    toggle: (s: Evidence) => {
      const existing = notes.find((p) => idFor(p) === idFor(s));
      if (
        !existing?.note.trim() ||
        window.confirm("此摘录带有批注。确定移除摘录和批注吗？")
      )
        data.toggle(s);
    },
  };
  const pick = () =>
    document.querySelector<HTMLInputElement>("aside input[type=file]")?.click();
  const go = (t: Tab) => {
    if (t !== "board") setDemoBatch(false);
    if (t !== "audit") setAuto("");
    setTab(t);
    setDrawer(false);
    main.current?.scrollTo(0, 0);
  };
  const add = async (files: File[]) => {
    const ids = await data.add(files);
    if (ids.length) {
      setDrawer(false);
      setQuery("");
      if (!["review", "audit", "board"].includes(tab)) go("search");
    }
  };
  const useSample = async () => {
    if ((await data.example()).length === 2) {
      setQuery("");
      go("review");
    }
  };
  const tryPaper = async () => {
    const [id] = await data.add(
      [new File([examplePaper.text], examplePaper.name)],
      true,
    );
    if (id) {
      setAuto(id);
      setReport(undefined);
      go("audit");
    }
  };
  const tryBatch = () => {
    setDemoBatch(true);
    go("board");
  };
  useEffect(() => {
    if (report?.sources.some((id) => !docs.some((d) => d.id === id)))
      setReport(undefined);
  }, [docs, report]);
  const ask = (text: string) => {
    void data.ask(text);
    setQuery("");
    main.current?.scrollTo(0, 0);
  };
  useEffect(() => {
    const hotkey = (e: KeyboardEvent) => {
      if (modal || document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") setDrawer(false);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        go("search");
        requestAnimationFrame(() =>
          document.getElementById("fast-search")?.focus(),
        );
      }
    };
    window.addEventListener("keydown", hotkey);
    return () => window.removeEventListener("keydown", hotkey);
  }, [modal]);

  const tabs = (
    <nav aria-label="工作台">
      {(
        [
          ["search", "查原文", Search],
          ["review", "双稿核对", Columns2],
          ["audit", "全文检查", ScanSearch],
          ["board", "审稿意见", MessagesSquare],
          ["evidence", "证据夹", Bookmark],
        ] as const
      ).map(([key, title, Icon]) => (
        <button key={key} onClick={() => go(key)} aria-pressed={tab === key}>
          <Icon />
          {title}
          {key === "evidence" && notes.length > 0 && (
            <span className="counter">{notes.length}</span>
          )}
        </button>
      ))}
    </nav>
  );
  return (
    <div className="shell">
      <header>
        <button
          className="brand"
          aria-label="天衡主页"
          onClick={() => go("search")}
        >
          <Mark />
          <span>CiteHorizon</span>
          <b>天衡</b>
        </button>
        {tabs}
        <div className="row">
          <button className="status" onClick={() => setModal("status")}>
            <i />
            {connected
              ? status.generate
                ? "模型就绪"
                : "本机增强"
              : "单文件离线"}
          </button>
          <button
            aria-label="使用帮助"
            title="使用帮助"
            className="icon"
            onClick={() => setModal("help")}
          >
            <CircleHelp />
          </button>
        </div>
      </header>
      <div className="mobile-top">
        <button className="plain" onClick={() => setDrawer(true)}>
          <PanelLeft />
          资料库（{docs.length}）
        </button>
        {!connected && canSave ? (
          <button
            className="plain"
            disabled={busy}
            onClick={() => setModal("save")}
          >
            <Download />
            另存工作区
          </button>
        ) : (
          <small>
            {data.activity || (connected ? "本机存储" : "仅本页保留")}
          </small>
        )}
      </div>
      <div className="work">
        {drawer && (
          <button
            className="scrim"
            aria-label="关闭侧栏"
            onClick={() => setDrawer(false)}
          />
        )}
        <aside className={drawer ? "visible" : ""} aria-label="资料库">
          <Library
            docs={docs}
            selected={selected}
            select={select}
            state={status}
            busy={busy}
            activity={data.activity}
            upload={(files) => void add(files)}
            close={() => setDrawer(false)}
            reindex={(d) => void data.update(d)}
            open={(d) => show(toEvidence(data.shelf.get(d.id)!, 1))}
            remove={(target) => setModal({ target })}
          />
          <input
            hidden
            type="file"
            aria-label="导入工作区"
            ref={workspace}
            accept=".citehorizon"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              const next = f && (await data.loadWorkspace(f));
              if (next) {
                setQuery("");
                setReport(undefined);
                go(next);
              }
            }}
          />
          <div className="store">
            {connected ? (
              <span>
                <HardDrive />
                {data.saving ? "正在保存更改" : "本机 SQLite 资料库"}
              </span>
            ) : canSave ? (
              <>
                <button
                  className="light"
                  disabled={busy}
                  onClick={() => setModal("save")}
                >
                  <Download />
                  保存工作区
                </button>
                <small>仅本页保留 · 关闭前请保存</small>
              </>
            ) : (
              <span>
                <ShieldCheck />
                资料仅在当前页面保留
              </span>
            )}
          </div>
        </aside>
        <main ref={main}>
          {data.saveError && (
            <div className="notice wrap" role="alert">
              {data.saveError}
              <button className="link" onClick={data.retry}>
                重试
              </button>
              <button className="link" onClick={() => setModal("save")}>
                下载备份
              </button>
            </div>
          )}
          {notice && (
            <div role="alert" className="notice">
              <span>{notice}</span>
              <button
                className="icon"
                aria-label="关闭提示"
                onClick={() => notify("")}
              >
                <X />
              </button>
            </div>
          )}
          {busy && !data.pending && (
            <div className="loading" role="status">
              {data.activity}…
            </div>
          )}
          <div className="surface">
            {tab === "search" &&
              (!docs.length ? (
                <Welcome
                  add={pick}
                  sample={useSample}
                  paper={tryPaper}
                  batch={tryBatch}
                  busy={busy}
                  restore={
                    connected ? undefined : () => workspace.current?.click()
                  }
                />
              ) : (
                <Research
                  index={data.shelf.index}
                  selected={active}
                  query={query}
                  setQuery={setQuery}
                  show={show}
                  pins={pins}
                  showDemo={active.some((d) =>
                    demo.some((s) => s.name === d.name),
                  )}
                  pending={data.pending}
                  ask={ask}
                  clear={() => setModal("clear")}
                  stop={data.stop}
                  turns={data.turns}
                  status={status}
                  openReview={() => go("review")}
                />
              ))}
            {tab === "review" && (
              <Review
                docs={active}
                attach={attach}
                show={show}
                pins={pins}
                add={pick}
                sample={useSample}
                selectAll={
                  docs.length >= 2
                    ? () => select(docs.map((d) => d.id))
                    : undefined
                }
              />
            )}
            {tab === "audit" && (
              <Audit
                docs={active}
                desk={data.desk}
                onSave={data.changeDesk}
                busy={busy}
                sample={tryPaper}
                add={pick}
                selectAll={
                  docs.length ? () => select(docs.map((d) => d.id)) : undefined
                }
                report={report}
                onReport={setReport}
                auto={auto}
                finishAuto={() => setAuto("")}
                show={show}
                create={task}
              />
            )}
            {tab === "board" && (
              <Board
                desk={data.desk}
                change={data.changeDesk}
                docs={docs}
                show={show}
                busy={busy}
                edit={(item) => setEditing({ item })}
                demo={demoBatch}
                finishDemo={() => setDemoBatch(false)}
                openAudit={() => go("audit")}
              />
            )}
            {tab === "evidence" && (
              <EvidenceBox
                docs={docs}
                notes={notes}
                pins={pins}
                show={show}
                setNote={data.setNote}
                turns={data.turns}
                openSearch={() => go("search")}
              />
            )}
          </div>
        </main>
      </div>
      {editing && (
        <ItemEditor
          draft={editing}
          desk={data.desk}
          save={data.changeDesk}
          docs={docs}
          close={() => setEditing(undefined)}
        />
      )}
      {modal && (
        <Dialog
          title={
            modal === "help"
              ? "使用帮助"
              : modal === "status"
                ? connected
                  ? "本机增强版"
                  : "单文件离线版"
                : modal === "save"
                  ? "保存工作区"
                  : modal === "clear"
                    ? "清空问答？"
                    : "target" in modal
                      ? "移除资料？"
                      : "原文片段"
          }
          close={() => setModal(undefined)}
        >
          {modal === "help" ? (
            <>
              <p>
                <b>查原文</b>　导入可信的 PDF、DOCX、UTF-8 文本或
                Markdown，勾选检索范围。按 Ctrl / ⌘ + K 进入搜索。扫描件需先
                OCR。
              </p>
              <p>
                <b>双稿核对</b>
                　选择两个版本，比较文字上下文相同的数字。数字多次出现或表述有变时，请查看「未配对」。
              </p>
              <p>
                <b>全文检查</b>
                　选中主稿，可另外纳入同版本的补充材料。检查结果可回到原文核实，或转为内部返修任务。
              </p>
              <p>
                <b>审稿意见</b>
                　手动添加或批量粘贴意见，关联修改前后的原句。可按轮次导出 Word
                和 Markdown 回复表。内部自查与私人备注会自动排除。
              </p>
              <p>
                <b>证据夹</b>　点击书签添加原文，补充个人批注后导出
                Markdown。问答只保留在当前页面。文件名和指纹也会随笔记导出。
              </p>
              <p>
                页码从 PDF 第一页开始计算，未必与印刷页码相同。DOCX
                只读取正文，复杂表格、公式及分栏请回到原件核实。
              </p>
              <div className="row wrap">
                <button className="plain" onClick={() => notices(true)}>
                  MIT 许可证
                </button>
                <button className="plain" onClick={() => notices()}>
                  <FileText />
                  第三方声明
                </button>
                <button className="light" onClick={() => setModal("status")}>
                  {connected ? "模型状态" : "离线说明"}
                </button>
              </div>
            </>
          ) : modal === "status" ? (
            connected ? (
              <ModelInfo state={status} refresh={() => void data.refresh()} />
            ) : (
              <>
                <p>
                  查原文、双稿核对、全文检查、审稿意见和证据夹都在此浏览器内运行，不需要模型或网络。
                </p>
                <p>
                  单文件版不会自动存储资料。关闭前可手动保存工作区，下一次打开空白页面时选择「打开工作区」。
                </p>
                <p>
                  如需本机 AI 问答与持久化资料库，使用带有{" "}
                  <code>server.mjs</code> 的便携包，在包内运行{" "}
                  <code>node server.mjs</code>。建议使用 Node.js 24.4 以上的
                  24.x 版本。
                </p>
              </>
            )
          ) : modal === "save" ? (
            <>
              <p>
                将保存 {docs.length} 份资料的提取文字、文件信息和 {notes.length}{" "}
                条摘录，以及 {data.desk.items.length}{" "}
                条审稿与返修记录（包含内部备注）、自定义指标和核查标记。工作区文件未加密，请自行保管。它不含原始附件、问答历史和扫描结果，重新检查即可生成报告。
              </p>
              <button
                className="primary"
                onClick={() => {
                  data.saveWorkspace();
                  setModal(undefined);
                }}
              >
                <Download />
                下载工作区
              </button>
            </>
          ) : modal === "clear" ? (
            <>
              <p>这会清空本页问答，已收藏的摘录和资料仍会保留。</p>
              <button
                className="danger"
                onClick={() => {
                  data.clear();
                  setModal(undefined);
                }}
              >
                确认清空
              </button>
            </>
          ) : "target" in modal ? (
            <>
              <p>
                将移除《{modal.target.name}
                》的本地索引、关联摘录与本页问答，并解除相关原句链接。已录入的意见、回复与备注会保留。磁盘上的原件保留。
              </p>
              <button
                className="danger"
                onClick={() => {
                  void data.update(modal.target, true);
                  setModal(undefined);
                }}
              >
                确认移除
              </button>
            </>
          ) : (
            <Reader
              s={modal.source}
              focus={modal.focus}
              doc={data.shelf.get(modal.source.docId)!}
              show={show}
              pins={pins}
            />
          )}
        </Dialog>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
