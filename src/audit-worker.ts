import { audit } from "./lib/audit";
import type { AuditRequest, AuditEvent } from "./lib/audit-model";
const report = (message: AuditEvent) => self.postMessage(message);
self.onmessage = (event: MessageEvent<AuditRequest>) => {
  try {
    report({
      result: audit(event.data, (done, total) => report({ done, total })),
    });
  } catch (err) {
    report({
      error:
        err instanceof Error ? err.message : "无法完成检查。请尝试单份稿件。",
    });
  }
};
