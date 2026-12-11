import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { resolvePaseoHome } from "./state";

const PROVIDER_TO_HARNESS: Record<string, string> = {
  antigravity: "agy",
};

const MAX_TITLE_CHARS = 120;

export interface PaseoTitleIndex {
  get(harness: string, sid: string): string | undefined;
}

const EMPTY_INDEX: PaseoTitleIndex = {
  get: () => undefined,
};

function cleanTitle(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const compact = raw.replace(/\s+/g, " ").trim();
  if (!compact) return "";
  const chars = [...compact];
  return chars.length > MAX_TITLE_CHARS ? `${chars.slice(0, MAX_TITLE_CHARS).join("")}…` : compact;
}

function unwrapSessionId(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("plugin:")) {
    try {
      const parsed = JSON.parse(trimmed.slice(7)) as { data?: { sessionId?: unknown } };
      if (typeof parsed?.data?.sessionId === "string" && parsed.data.sessionId.trim()) {
        return parsed.data.sessionId.trim();
      }
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function normalizeHarness(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const provider = raw.trim().toLowerCase();
  return PROVIDER_TO_HARNESS[provider] ?? provider;
}

function collectPersistenceTargets(record: Record<string, unknown>, fallbackHarness: string): Array<{ harness: string; sid: string; priority: number }> {
  const targets: Array<{ harness: string; sid: string; priority: number }> = [];
  const pushId = (harness: string, rawId: unknown, priority: number) => {
    const sid = unwrapSessionId(rawId);
    if (sid) targets.push({ harness, sid, priority });
  };

  const visitPersistence = (node: unknown, priority: number) => {
    if (!node || typeof node !== "object") return;
    const persistence = node as Record<string, unknown>;
    const harness = normalizeHarness(persistence.provider) || fallbackHarness;
    const metadata = persistence.metadata && typeof persistence.metadata === "object"
      ? (persistence.metadata as Record<string, unknown>)
      : null;
    const pluginData = metadata?.pluginProviderPersistence && typeof metadata.pluginProviderPersistence === "object"
      ? ((metadata.pluginProviderPersistence as Record<string, unknown>).data as Record<string, unknown> | undefined)
      : null;
    pushId(harness, persistence.nativeHandle, priority);
    pushId(harness, persistence.sessionId, priority);
    pushId(harness, metadata?.threadId, priority);
    pushId(harness, pluginData?.sessionId, priority);
  };

  visitPersistence(record.persistence, 1);
  if (Array.isArray(record.previousSessions)) {
    for (const prev of record.previousSessions) {
      visitPersistence(prev, 0);
    }
  }
  pushId(fallbackHarness, record.sessionId, 1);
  pushId(fallbackHarness, record.id, 1);

  return targets;
}

function recordTimestamp(record: Record<string, unknown>): number {
  for (const field of [record.updatedAt, record.lastActivityAt, record.createdAt]) {
    if (typeof field === "string") {
      const ts = Date.parse(field);
      if (Number.isFinite(ts)) return ts;
    }
  }
  return 0;
}

interface TitleEntry {
  title: string;
  ts: number;
  priority: number;
}

function putEntry(map: Map<string, TitleEntry>, key: string, title: string, ts: number, priority: number): void {
  const prev = map.get(key);
  if (!prev || ts > prev.ts || (ts === prev.ts && priority >= prev.priority)) {
    map.set(key, { title, ts, priority });
  }
}

export async function loadPaseoTitles(
  agentsDir = join(resolvePaseoHome(), "agents"),
): Promise<PaseoTitleIndex> {
  let workspaceEntries;
  try {
    workspaceEntries = await readdir(agentsDir, { withFileTypes: true });
  } catch {
    return EMPTY_INDEX;
  }

  const byHarnessSid = new Map<string, TitleEntry>();
  const bySid = new Map<string, TitleEntry>();

  const files: string[] = [];
  for (const entry of workspaceEntries) {
    if (!entry.isDirectory()) continue;
    const dir = join(agentsDir, entry.name);
    let children;
    try {
      children = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const child of children) {
      if (child.isFile() && child.name.endsWith(".json")) {
        files.push(join(dir, child.name));
      }
    }
  }

  await Promise.all(
    files.map(async (file) => {
      let raw: string;
      try {
        raw = await readFile(file, "utf8");
      } catch {
        return;
      }
      let record: Record<string, unknown>;
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== "object") return;
        record = parsed as Record<string, unknown>;
      } catch {
        return;
      }
      const title = cleanTitle(record.title);
      if (!title) return;
      const fallbackHarness = normalizeHarness(record.provider);
      const ts = recordTimestamp(record);
      for (const { harness, sid, priority } of collectPersistenceTargets(record, fallbackHarness)) {
        if (harness) putEntry(byHarnessSid, `${harness}\u0001${sid}`, title, ts, priority);
        putEntry(bySid, sid, title, ts, priority);
      }
    }),
  );

  return {
    get(harness: string, sid: string): string | undefined {
      return byHarnessSid.get(`${harness}\u0001${sid}`)?.title ?? bySid.get(sid)?.title;
    },
  };
}
