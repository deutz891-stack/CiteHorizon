import type { ChatEvent, Evidence, Mode } from "./types";

export type Turn = {
  question: string;
  answer: string;
  sources: Evidence[];
  mode?: Mode;
  note?: string;
  pending?: boolean;
};

export async function check(response: Response) {
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || "本地服务暂时不可用，请重试。");
  }
  return response;
}

export async function* chatEvents(
  response: Response,
): AsyncGenerator<ChatEvent> {
  if (!response.body) throw new Error("无法读取回复。");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("连接中断，请重新提问。");
      buffer += value;
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop()!;
      for (const frame of frames) {
        if (!frame.startsWith("data: ")) continue;
        const event = JSON.parse(frame.slice(6)) as ChatEvent;
        yield event;
        if (event.type === "done") return;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export function where(s: Evidence) {
  return s.page ? `第 ${s.page} 页 · 片段 ${s.position}` : `片段 ${s.position}`;
}

export function markdown(turns: Turn[]) {
  const escape = (value: string) =>
    value.replace(/[\\`*_[\]<>#!|]/g, "\\$&").replace(/^\s*[-+>]/gm, "\\$&");
  return (
    "# CiteHorizon\n\n" +
    turns
      .map((t) => {
        const refs = t.sources.map(
          (s, i) =>
            `**[${i + 1}] ${escape(s.name)} · ${where(s)}**\n\n> ${escape(s.content).replace(/\n/g, "\n> ")}`,
        );
        return [
          `## ${escape(t.question)}`,
          escape(t.answer || t.note || ""),
          ...refs,
        ].join("\n\n");
      })
      .join("\n\n---\n\n")
  );
}
