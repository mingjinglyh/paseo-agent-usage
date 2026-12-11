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

function collectCandidateIds(record: Record<string, unknown>): string[] {
  const persistence = record.persistence && typeof record.persistence === "object"
    ? (record.persistence as Record<string, unknown>)
    : null;
  const metadata = persistence?.metadata && typeof persistence.metadata === "object"
    ? (persistence.metadata as Record<string, unknown>)
    : null;
  const candidates = [
    unwrapSessionId(persistence?.nativeHandle),
    unwrapSessionId(persistence?.sessionId),
    unwrapSessionId(metadata?.threadId),
    unwrapSessionId(record.sessionId),
    unwrapSessionId(record.id),
  ];
  return [...new Set(candidates.filter(Boolean))];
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
}

function putEntry(map: Map<string, TitleEntry>, key: string, title: string, ts: number): void {
  const prev = map.get(key);
  if (!prev || ts >= prev.ts) {
    map.set(key, { title, ts });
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
      const provider = typeof record.provider === "string" ? record.provider.trim().toLowerCase() : "";
      const harness = PROVIDER_TO_HARNESS[provider] ?? provider;
      const ts = recordTimestamp(record);
      for (const sid of collectCandidateIds(record)) {
        if (harness) putEntry(byHarnessSid, `${harness}\u0001${sid}`, title, ts);
        putEntry(bySid, sid, title, ts);
      }
    }),
  );

  return {
    get(harness: string, sid: string): string | undefined {
      return byHarnessSid.get(`${harness}\u0001${sid}`)?.title ?? bySid.get(sid)?.title;
    },
  };
}
