import { useEffect, useRef, useState } from "react";
import { api, connected, errorText, hashFile } from "./lib/bridge";
import {
  restore,
  Collection,
  type Pin,
  type Source,
  idFor,
  KEYWORD_STATUS,
  snapshot,
} from "./lib/workspace";
import { type Status, type Evidence, type Doc, MAX_LIBRARY } from "./lib/types";
import { type Turn, chatEvents } from "./lib/client";
import { save } from "./lib/export";
import { validateFile, extract } from "./lib/processor";
import { demo } from "./lib/demo";
import {
  detach,
  emptyDesk,
  hasWork,
  validateDesk,
  type Desk,
} from "./lib/desk";

export function useLibrary() {
  const [shelf, setShelf] = useState(() => new Collection());
  const [docs, display] = useState<Source[]>([]);
  const [selected, select] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>(KEYWORD_STATUS);
  const [turns, changeTurns] = useState<Turn[]>([]);
  const [notes, write] = useState<Pin[]>([]);
  const [notice, notify] = useState("");
  const [activity, task] = useState(connected ? "读取资料库" : "");
  const [saving, savingNow] = useState(false);
  const [recovered, setRecovered] = useState(true);
  const ctrl = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const pending = !!turns.at(-1)?.pending;
  const busy = pending || !!activity;
  const pinQueue = useRef(Promise.resolve());
  const dirty = useRef(false);
  const [desk, setDesk] = useState<Desk>(emptyDesk);
  const [savingDesk, busyDesk] = useState(false);
  const [saveError, deskError] = useState("");
  const revision = useRef(0);
  const deskQueue = useRef(Promise.resolve(true));
  function changeDesk(data: Desk) {
    const next = validateDesk(
      data,
      (id, pos) => shelf.get(id)?.parts[pos - 1]?.content,
    );
    setDesk(next);
    dirty.current = true;
    if (!connected) return;
    busyDesk(true);
    const job = deskQueue.current
      .then(async () => {
        const r = await (
          await api("desk", "PUT", { desk: next, revision: revision.current })
        ).json();
        revision.current = r.revision;
        deskError("");
        return true;
      })
      .catch((e) => {
        deskError("尚未写入本机。" + errorText(e));
        return false;
      });
    deskQueue.current = job;
    void job.finally(() => {
      if (deskQueue.current === job) busyDesk(false);
    });
  }

  function setNotes(next: Pin[]) {
    write(next);
    dirty.current = true;
    if (!connected) return;
    savingNow(true);
    const job = pinQueue.current
      .then(async () => {
        await api("pins", "PUT", { pins: next });
        setRecovered(true);
      })
      .catch((err) => {
        setRecovered(false);
        notify("批注未能写入本机，请先导出笔记。" + errorText(err));
      });
    pinQueue.current = job;
    job.finally(() => {
      if (pinQueue.current === job) savingNow(false);
    });
  }
  const toggle = (s: Evidence) =>
    setNotes(
      notes.some((p) => idFor(p) === idFor(s))
        ? notes.filter((p) => idFor(p) !== idFor(s))
        : [...notes, { docId: s.docId, position: s.position, note: "" }],
    );
  const setNote = (id: string, note: string) =>
    setNotes(notes.map((p) => (idFor(p) === id ? { ...p, note } : p)));

  function install(next: Collection, pins: Pin[], desk: Desk) {
    setDesk(desk);
    setShelf(next);
    const sources = next.docs;
    display(sources);
    select(sources.map((d) => d.id));
    write(pins);
  }
  async function refresh() {
    if (!connected) return;
    try {
      setStatus(await (await api("status")).json());
    } catch (e) {
      notify(errorText(e));
    }
  }
  useEffect(() => {
    mounted.current = true;
    if (connected) {
      api("library")
        .then((res) => res.json())
        .then((data) => {
          if (mounted.current) {
            const shelf = new Collection(data.sources.reverse());
            revision.current = data.revision;
            install(
              shelf,
              data.pins,
              validateDesk(
                data.desk,
                (id, p) => shelf.get(id)?.parts[p - 1]?.content,
              ),
            );
          }
        })
        .catch((e) => notify(errorText(e)))
        .finally(() => task(""));
      void refresh();
    }
    return () => {
      mounted.current = false;
      ctrl.current?.abort();
    };
  }, []);
  useEffect(() => {
    function leave(e: BeforeUnloadEvent) {
      if (
        (!connected && dirty.current && (docs.length || hasWork(desk))) ||
        (connected && (saving || savingDesk || saveError || !recovered))
      ) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [docs, desk, saving, savingDesk, saveError, recovered]);

  function saveWorkspace() {
    save(
      "CiteHorizon.citehorizon",
      snapshot(docs, notes, desk),
      "application/json",
    );
    dirty.current = false;
  }
  async function loadWorkspace(file: File) {
    if (busy || connected || docs.length) return false;
    if (
      hasWork(desk) &&
      !window.confirm(
        "导入会替换本页的审稿意见和检查设置。已另存当前工作区并确认继续吗？",
      )
    )
      return false;
    task("打开工作区");
    notify("");
    try {
      if (file.size > 40 * 1024 * 1024)
        throw new Error("工作区文件超过 40 MiB。");
      const result = restore(await file.text());
      install(result.shelf, result.pins, result.desk);
      dirty.current = false;
      return result.desk.items.length && !result.shelf.docs.length
        ? ("board" as const)
        : ("search" as const);
    } catch (e) {
      notify("无法打开工作区。" + errorText(e));
      return false;
    } finally {
      task("");
    }
  }

  async function add(files: File[], example = false) {
    if (busy || !files.length) return [];
    const ids: string[] = [],
      issues: string[] = [];
    let duplicates = 0;
    notify("");
    try {
      for (const [i, file] of files.entries()) {
        task(`正在导入 ${i + 1}/${files.length}`);
        try {
          validateFile(file.name, file.size);
          const bytes = await file.arrayBuffer();
          const hash = await hashFile(bytes);
          const match = shelf.findHash(hash);
          if (match) {
            ids.push(match.id);
            duplicates++;
            continue;
          }
          const { parts, pages } = await extract(
            file.name,
            new Uint8Array(bytes),
          );
          const source: Source = {
            id: crypto.randomUUID(),
            hash,
            name: file.name,
            size: file.size,
            uploadedAt: new Date().toISOString(),
            indexed: false,
            parts,
            pages,
            chunks: parts.length,
          };
          if (shelf.index.size + parts.length > MAX_LIBRARY)
            throw new Error("资料库已达到 4,000 个片段的上限。");
          if (connected) {
            const result = await (await api("library", "POST", source)).json();
            if (result.duplicate)
              throw new Error("该文件已在其他页面导入，请刷新。");
            source.id = result.id;
          }
          shelf.add(source);
          ids.push(source.id);
          dirty.current = true;
          display(shelf.docs);
        } catch (e) {
          issues.push(file.name + " · " + errorText(e));
        }
      }
      select((current) => [
        ...new Set(example && ids.length ? ids : [...current, ...ids]),
      ]);
      notify(
        issues.slice(0, 3).join(" / ") ||
          (duplicates
            ? "已选中已有资料，跳过 " + duplicates + " 个重复文件。"
            : ""),
      );
      return ids;
    } finally {
      task("");
    }
  }
  async function update(d: Doc, remove = false) {
    if (busy) return;
    task(remove ? "正在移除" : "建立向量索引");
    notify("");
    try {
      if (remove) {
        if (connected) {
          await pinQueue.current;
          if (!(await deskQueue.current))
            throw new Error("审稿记录尚未写入，请先备份并刷新。");
          const result = await (
            await api(
              "library?id=" +
                encodeURIComponent(d.id) +
                "&revision=" +
                revision.current,
              "DELETE",
            )
          ).json();
          revision.current = result.revision;
        }
        const next = new Collection(docs.filter((s) => s.id !== d.id));
        setShelf(next);
        setDesk((prev) => detach(prev, d.id));
        display(next.docs);
        write(notes.filter((p) => p.docId !== d.id));
        select(selected.filter((id) => id !== d.id));
        changeTurns([]);
        dirty.current = true;
      } else if (connected) {
        await api("library", "PATCH", { id: d.id });
        const source = shelf.get(d.id);
        if (source) source.indexed = true;
        display(shelf.docs);
      }
    } catch (e) {
      notify(errorText(e));
    } finally {
      task("");
    }
  }
  async function ask(q: string) {
    const question = q.trim();
    if (!connected || !question || busy || !selected.length || ctrl.current)
      return;
    const stop = new AbortController();
    ctrl.current = stop;
    notify("");
    changeTurns((prev) => [
      ...prev,
      { question, answer: "", pending: true, sources: [] },
    ]);
    const change = (values: Partial<Turn>) =>
      changeTurns((prev) => [
        ...prev.slice(0, -1),
        { ...prev.at(-1)!, ...values },
      ]);
    let answer = "";
    try {
      const res = await api(
        "chat",
        "POST",
        { query: question, ids: selected, searchOnly: !status.generate },
        stop.signal,
      );
      for await (const event of chatEvents(res)) {
        if (event.type === "sources")
          change({ sources: event.sources, mode: event.mode });
        if (event.type === "token") {
          answer += event.text;
          change({ answer });
        }
        if (event.type === "done")
          change({
            pending: false,
            note: event.note,
            answer: event.generated ? answer : "",
          });
      }
    } catch (e) {
      change({
        pending: false,
        note: stop.signal.aborted ? "已停止回答。" : errorText(e),
        answer: "",
      });
    } finally {
      ctrl.current = null;
    }
  }
  return {
    docs,
    shelf,
    selected,
    select,
    status,
    refresh,
    notes,
    toggle,
    setNote,
    update,
    ask,
    turns,
    pending,
    clear: () => changeTurns([]),
    stop: () => ctrl.current?.abort(),
    notice,
    notify,
    activity,
    busy,
    desk,
    changeDesk,
    saveError,
    retry: () => changeDesk(desk),
    saving: saving || savingDesk,
    saveWorkspace,
    loadWorkspace,
    add,
    example: () =>
      add(
        demo.map((d) => new File([d.text], d.name)),
        true,
      ),
  };
}
