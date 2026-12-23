import { check } from "./client";
const key = document.querySelector<HTMLMetaElement>(
  'meta[name="citehorizon-token"]',
)?.content;
export const connected =
  Boolean(key) &&
  location.protocol === "http:" &&
  location.hostname === "127.0.0.1";

export async function api(
  path: string,
  method = "GET",
  data?: unknown,
  signal?: AbortSignal,
) {
  if (!connected || !key) throw new Error("此功能需开启本机增强版。");
  return check(
    await fetch("/api/" + path, {
      method,
      headers: { "x-citehorizon": key, "content-type": "application/json" },
      cache: "no-store",
      redirect: "error",
      signal,
      body: data ? JSON.stringify(data) : undefined,
    }),
  );
}
export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "操作失败，请重试。";

export async function hashFile(buffer: ArrayBuffer) {
  if (!crypto?.subtle)
    throw new Error(
      "当前浏览器缺少本地文件校验功能，请使用新版 Edge 或 Chrome。",
    );
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}
