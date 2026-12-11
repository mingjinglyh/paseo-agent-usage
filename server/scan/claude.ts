import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { applySession, recordCall, recordFileBucket, recordFileSession, type FileState, type RecentContribution, type ScanState, type SessionEntry, type UsageBucket } from "./state";
import { clipTitle, firstMessageText, forEachNewLine, localHourKey, MACHINE_LABEL, num } from "./util";

const TAIL_TITLE_BYTES = 256 * 1024;

function parseClaudeTitleLine(line: string, allowAgentName: boolean): { title: string; isCustom: boolean; sid: string } | null {
  if (!line.includes('"custom-title"') && (!allowAgentName || !line.includes('"agent-name"'))) return null;
  try {
    const entry = JSON.parse(line) as { type?: unknown; customTitle?: unknown; agentName?: unknown; sessionId?: unknown };
    const sid = typeof entry?.sessionId === "string" ? entry.sessionId : "";
    if (entry?.type === "custom-title" && typeof entry.customTitle === "string") {
      const title = clipTitle(entry.customTitle);
      if (title) return { title, isCustom: true, sid };
    }
    if (allowAgentName && entry?.type === "agent-name" && typeof entry.agentName === "string") {
      const title = clipTitle(entry.agentName);
      if (title) return { title, isCustom: false, sid };
    }
  } catch {
    /* ignore malformed title records */
  }
  return null;
}

async function readTailCustomTitle(path: string, size: number, allowAgentName: boolean): Promise<{ title: string; sid: string } | null> {
  if (size <= 0) return null;
  const start = Math.max(0, size - TAIL_TITLE_BYTES);
  const length = size - start;
  let handle;
  try {
    handle = await open(path, "r");
    const buffer = Buffer.allocUnsafe(length);
    let offset = 0;
    while (offset < length) {
      const { bytesRead } = await handle.read(buffer, offset, length - offset, start + offset);
      if (bytesRead <= 0) break;
      offset += bytesRead;
    }
    const text = buffer.subarray(0, offset).toString("utf8");
    const lines = text.split("\n");
    const firstIndex = start > 0 ? 1 : 0;
    let bestCustom = "";
    let bestAgentName = "";
    let bestSid = "";
    for (let i = firstIndex; i < lines.length; i += 1) {
      const parsed = parseClaudeTitleLine(lines[i] ?? "", allowAgentName);
      if (!parsed) continue;
      if (parsed.isCustom) {
        bestCustom = parsed.title;
        if (parsed.sid) bestSid = parsed.sid;
      } else {
        bestAgentName = parsed.title;
        if (parsed.sid && !bestCustom) bestSid = parsed.sid;
      }
    }
    const title = bestCustom || bestAgentName;
    return title ? { title, sid: bestSid } : null;
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

export const CLAUDE = "claude";

export function claudeRoots(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = homedir();
  const base = env.CLAUDE_CONFIG_DIR?.trim() || join(home, ".claude");
  return [...new Set([join(base, "projects"), join(home, ".config", "claude", "projects")])];
}

export async function scanClaudeFile(state: ScanState, path: string): Promise<void> {
  const previousState = state.files[path];
  const recent = new Map<string, RecentContribution>();
  const fileBuckets: Record<string, UsageBucket> = previousState?.buckets ? { ...previousState.buckets } : {};
  const fileSessions: Record<string, SessionEntry> = previousState?.sessions ? { ...previousState.sessions } : {};
  let sessionTitle = previousState?.sessionTitle ?? "";
  let customTitle = previousState?.customTitle ?? "";
  let sawCustomTitle = false;
  let sawAgentNameTitle = "";
  let titleSid = "";
  const isSubagent = /[\\/]subagents[\\/]/i.test(path);
  if (previousState?.recent) {
    for (const contribution of previousState.recent) recent.set(contribution.id, contribution);
  }
  const result = await forEachNewLine(path, previousState?.offset ?? 0, (line) => {
    const parsedTitle = parseClaudeTitleLine(line, !isSubagent);
    if (parsedTitle) {
      if (parsedTitle.isCustom) {
        customTitle = parsedTitle.title;
        sessionTitle = parsedTitle.title;
        sawCustomTitle = true;
        if (parsedTitle.sid) titleSid = parsedTitle.sid;
      } else if (!customTitle && !sawCustomTitle) {
        sawAgentNameTitle = parsedTitle.title;
        if (parsedTitle.sid && !titleSid) titleSid = parsedTitle.sid;
      }
      return;
    }
    if (!line.includes('"sessionId"')) return;
    if (line.includes('"type":"user"')) {
      try {
        const entry = JSON.parse(line);
        if (entry?.type === "user") {
          const raw = firstMessageText(entry.message?.content);
          const text = raw && !MACHINE_LABEL.test(raw.trim()) ? clipTitle(raw) : "";
          if (text && !sessionTitle) sessionTitle = text;
          return;
        }
      } catch {
        /* fall through: this line is not a parseable user entry */
      }
    }
    if (!line.includes('"usage"') || !line.includes('"assistant"')) return;
    let entry: any;
    try {
      entry = JSON.parse(line);
    } catch {
      return;
    }
    if (entry?.type !== "assistant") return;
    const message = entry.message;
    if (!message || typeof message !== "object") return;
    const usage = message.usage;
    if (!usage || typeof usage !== "object") return;
    const ts = Date.parse(entry.timestamp);
    if (!Number.isFinite(ts)) return;
    const id = typeof message.id === "string" && message.id ? message.id : null;
    const sid = typeof entry.sessionId === "string" ? entry.sessionId : "";
    const contribution: RecentContribution = {
      id: id ?? "",
      d: localHourKey(ts),
      m: typeof message.model === "string" && message.model ? message.model : "unknown",
      p: typeof entry.cwd === "string" ? entry.cwd : "",
      i: num(usage.input_tokens),
      o: num(usage.output_tokens),
      cr: num(usage.cache_read_input_tokens),
      cw: num(usage.cache_creation_input_tokens),
      rz: num((usage.output_tokens_details as { thinking_tokens?: unknown } | undefined)?.thinking_tokens),
    };
    if (id && recent.has(id)) {
      const before = recent.get(id) as RecentContribution;
      recordFileBucket(state, fileBuckets, before.d, CLAUDE, before.m, before.p, {
        r: -1,
        i: -before.i,
        o: -before.o,
        cr: -before.cr,
        cw: -before.cw,
        rz: -before.rz,
      });
      recordFileSession(state, fileSessions, CLAUDE, sid, {
        r: -1,
        i: -before.i,
        o: -before.o,
        cr: -before.cr,
        cw: -before.cw,
        rz: -before.rz,
        model: before.m,
      });
    }
    if (id) {
      recent.set(id, contribution);
      if (recent.size > 96) {
        const oldest = recent.keys().next().value;
        if (typeof oldest === "string" && oldest !== id) recent.delete(oldest);
      }
    }
    recordFileBucket(state, fileBuckets, contribution.d, CLAUDE, contribution.m, contribution.p, {
      r: 1,
      i: contribution.i,
      o: contribution.o,
      cr: contribution.cr,
      cw: contribution.cw,
      rz: contribution.rz,
    });
    recordFileSession(state, fileSessions, CLAUDE, sid, {
      t: ts,
      r: 1,
      p: contribution.p,
      i: contribution.i,
      o: contribution.o,
      cr: contribution.cr,
      cw: contribution.cw,
      rz: contribution.rz,
      model: contribution.m,
      title: (customTitle || sessionTitle) || undefined,
      titleOverride: Boolean(customTitle),
    });
    recordCall(
      state,
      CLAUDE,
      {
        t: ts,
        m: contribution.m,
        p: contribution.p,
        s: sid,
        i: contribution.i,
        o: contribution.o,
        cr: contribution.cr,
        cw: contribution.cw,
        rz: contribution.rz,
        cost: 0,
        credits: 0,
        id: id ?? undefined,
        f: path,
      },
      id ?? undefined,
    );
  });
  if (!result) return;
  if (!sawCustomTitle && sawAgentNameTitle) {
    customTitle = sawAgentNameTitle;
    sessionTitle = sawAgentNameTitle;
    sawCustomTitle = true;
  }
  if (!previousState?.customTitleChecked && !sawCustomTitle) {
    const tailTitle = await readTailCustomTitle(path, result.size, !isSubagent);
    if (tailTitle) {
      customTitle = tailTitle.title;
      sessionTitle = tailTitle.title;
      sawCustomTitle = true;
      if (tailTitle.sid) titleSid = tailTitle.sid;
    }
  }
  if (sawCustomTitle && customTitle) {
    const sids = new Set<string>();
    for (const key of Object.keys(fileSessions)) {
      if (key.startsWith(`${CLAUDE}\u0001`)) sids.add(key.slice(CLAUDE.length + 1));
    }
    if (titleSid) sids.add(titleSid);
    if (sids.size === 0 && !isSubagent) {
      const stem = basename(path, ".jsonl");
      if (stem) sids.add(stem);
    }
    for (const sid of sids) {
      applySession(state.sessions, CLAUDE, sid, { r: 0, title: customTitle, titleOverride: true });
      applySession(fileSessions, CLAUDE, sid, { r: 0, title: customTitle, titleOverride: true });
    }
  }
  const ledgerFrom0 = !previousState || previousState.offset === 0 || Boolean(previousState.ledgerFrom0);
  const fileState: FileState = { offset: result.offset, size: result.size, mtimeMs: result.mtimeMs, customTitleChecked: true };
  if (ledgerFrom0) fileState.ledgerFrom0 = true;
  if (sessionTitle) fileState.sessionTitle = sessionTitle;
  if (customTitle) fileState.customTitle = customTitle;
  if (recent.size > 0) fileState.recent = [...recent.values()].slice(-96);
  if (Object.keys(fileBuckets).length > 0) fileState.buckets = fileBuckets;
  if (Object.keys(fileSessions).length > 0) fileState.sessions = fileSessions;
  state.files[path] = fileState;
}
