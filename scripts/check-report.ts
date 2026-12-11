import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildAgentReport, buildProjectDetailReport, buildProjectsReport, buildReport } from "../server/report";
import { scanClaudeFile } from "../server/scan/claude";
import { loadPaseoTitles } from "../server/scan/paseo-titles";
import type { ScanState, UsageBucket } from "../server/scan/state";
import { STATE_VERSION } from "../server/scan/state";
import { sessionCacheHitText } from "../client/views/shared";

const now = new Date();
const dateKey = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const hourKey = (date: Date): string => `${dateKey(date)}T${String(date.getHours()).padStart(2, "0")}`;
const bucket = (calls: number, input: number, output: number, cacheRead: number, cacheWrite: number, cost: number): UsageBucket => ({
  r: calls,
  i: input,
  o: output,
  cr: cacheRead,
  cw: cacheWrite,
  rz: 0,
  cost,
  credits: 0,
});
const add = (records: Record<string, UsageBucket>, key: string, value: UsageBucket): void => {
  records[key] = { ...value };
};
const b = (hour: Date, harness: string, model: string, project: string): string => [hourKey(hour), harness, model, project].join("\u0001");

const current = new Date(now.getTime() - 60 * 60 * 1000);
const previous = new Date(now.getTime() - 8 * 86_400_000);
const buckets: Record<string, UsageBucket> = {};
add(buckets, b(current, "codex", "gpt-test", "project-a"), bucket(2, 100, 50, 400, 10, 0.2));
add(buckets, b(previous, "claude", "claude-test", "project-b"), bucket(1, 80, 20, 200, 0, 0.1));

const sessionStart = current.getTime();
const previousStart = previous.getTime();
const state: ScanState = {
  version: STATE_VERSION,
  buckets,
  sessions: {
    "codex\u0001s-current": { s: sessionStart, e: sessionStart + 30 * 60_000, r: 2, i: 100, o: 50, cr: 400, cw: 10, rz: 0, cost: 0.2, credits: 0, p: "project-a", title: "Current session" },
    "claude\u0001s-legacy": { s: sessionStart + 1000, e: sessionStart + 10_000, r: 1, i: 500, o: 100, cr: 0, cw: 0, rz: 0, cost: 0, credits: 0, p: "project-a", title: "Legacy session" },
    "claude\u0001s-previous": { s: previousStart, e: previousStart + 20 * 60_000, r: 1, i: 80, o: 20, cr: 200, cw: 0, rz: 0, cost: 0.1, credits: 0, p: "project-b", title: "Previous session" },
  },
  files: {},
  recent: {
    codex: [
      { t: sessionStart, m: "gpt-test", p: "project-a", s: "s-current", i: 100, o: 50, cr: 400, cw: 10, rz: 0, cost: 0.2, credits: 0 },
    ],
  },
  opencode: { watermark: 0, lastId: "" },
  pi: { seen: [] },
  hosts: {},
  meta: { lastScanAt: now.getTime(), scanError: null },
};

const enabled = new Set(["claude", "codex", "opencode", "pi"]);
const report = buildReport(state, "7d", { scanning: false, done: 0, total: 0 }, [], undefined, enabled, null, "day");
assert.equal(report.totals.requests, 2);
assert.equal(report.previousTotals.requests, 1);
assert.equal(report.series.length, 7);
assert.equal(new Date(`${report.calendar.start}T00:00:00.000Z`).getUTCDay(), 1, "calendar starts on Monday");
assert.equal(report.hourOfWeek.tokens.length, 168);
assert.equal(report.hourOfDay.tokens.length, 24);
assert.equal(report.weekday.tokens.length, 7);
assert.equal(report.sessionStats.count, 2);
assert.equal(report.sessionStats.unpricedCount, 1, "legacy session without models should be marked unpriced");
assert.equal(report.sessionStats.scatter.length, 2);
assert.equal(report.sessionStats.top.find((item) => item.id === "s-current")?.costSource, "reported");
assert.equal(report.sessionStats.top.find((item) => item.id === "s-legacy")?.costSource, "unpriced");
assert.equal(report.sessionStats.top.find((item) => item.id === "s-current")?.title, "Current session");
assert.equal(report.requestStats.sampled, 1);
assert.equal(report.pairs.agentModels.rows[0], "codex");
assert.equal(report.pairs.agentHours.cols.length, 24);
assert.equal(report.monthToDate.requests >= 2, true);
assert.equal(report.origins[0]?.id, "local");

const agent = buildAgentReport(state, "codex", "7d", undefined, enabled, null, "day");
assert.equal(agent.totals.requests, 2);
assert.equal(agent.sessionCount, 1);
assert.equal(agent.sessionStats.count, 1);
assert.equal(agent.series.length, 7);

async function checkPaseoTitlesAndCacheRate(): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "agent-usage-paseo-titles-"));
  try {
    const wsDir = join(root, "workspace-a");
    await mkdir(wsDir, { recursive: true });
    await writeFile(
      join(wsDir, "agent-1.json"),
      JSON.stringify({
        id: "agent-1",
        provider: "antigravity",
        title: "Paseo Agy Title",
        updatedAt: "2026-12-10T10:00:00.000Z",
        persistence: {
          provider: "antigravity",
          sessionId: 'plugin:{"version":1,"data":{"sessionId":"agy-sess-1"}}',
        },
        previousSessions: [
          {
            provider: "claude",
            sessionId: "claude-prev-1",
            nativeHandle: "claude-prev-1",
          },
        ],
      }),
    );
    await writeFile(
      join(wsDir, "agent-2.json"),
      JSON.stringify({
        id: "agent-2",
        provider: "claude",
        title: "Paseo Claude Title",
        updatedAt: "2026-12-10T11:00:00.000Z",
        persistence: {
          provider: "claude",
          nativeHandle: "s-legacy",
        },
      }),
    );

    const codexIndex = join(root, "codex-session-index.jsonl");
    await writeFile(
      codexIndex,
      `${JSON.stringify({ id: "s-current", thread_name: "Codex Index Title", updated_at: "2026-12-10T09:00:00.000Z" })}\n`,
    );

    const titles = await loadPaseoTitles(root, codexIndex);
    assert.equal(titles.get("agy", "agy-sess-1"), "Paseo Agy Title");
    assert.equal(titles.get("claude", "claude-prev-1"), "Paseo Agy Title");
    assert.equal(titles.get("claude", "s-legacy"), "Paseo Claude Title");
    assert.equal(titles.get("codex", "s-current"), "Codex Index Title");

    const localAndRemoteState: ScanState = {
      ...state,
      sessions: {
        ...state.sessions,
        "agy\u0001agy-sess-1": { s: sessionStart + 2000, e: sessionStart + 20_000, r: 2, i: 100, o: 50, cr: 900, cw: 0, rz: 0, cost: 0, credits: 0, p: "project-a" },
        "claude\u0001s-machine": { s: sessionStart + 3000, e: sessionStart + 15_000, r: 1, i: 50, o: 10, cr: 50, cw: 0, rz: 0, cost: 0, credits: 0, p: "project-a", title: "<system-reminder> hidden" },
      },
      hosts: {
        "remote-host": {
          target: "user@example.com",
          buckets: {},
          recent: {},
          sessions: {
            "claude\u0001s-legacy": { s: sessionStart + 4000, e: sessionStart + 12_000, r: 1, i: 10, o: 5, cr: 90, cw: 0, rz: 0, cost: 0, credits: 0, p: "remote-proj", title: "Remote Native Title" },
          },
          lastPullAt: now.getTime(),
          lastAttemptAt: now.getTime(),
          lastError: null,
          node: "v22.0.0",
          generatedAt: now.getTime(),
        },
      },
    };
    const allEnabled = new Set(["claude", "codex", "opencode", "pi", "agy"]);
    const withTitles = buildReport(localAndRemoteState, "7d", { scanning: false, done: 0, total: 0 }, [], undefined, allEnabled, null, "day", undefined, titles);
    const localAgy = withTitles.sessionStats.top.find((item) => item.id === "agy-sess-1");
    assert.equal(localAgy?.title, "Paseo Agy Title");
    assert.equal(sessionCacheHitText(localAgy!), "90.0%");
    const localClaude = withTitles.sessionStats.top.find((item) => item.id === "s-legacy" && item.project === "project-a");
    assert.equal(localClaude?.title, "Paseo Claude Title");
    const remoteClaude = withTitles.sessionStats.top.find((item) => item.id === "s-legacy" && item.project === "remote-proj");
    assert.equal(remoteClaude?.title, "Remote Native Title", "remote sessions must not use local Paseo titles");
    const machineFiltered = withTitles.sessionStats.top.find((item) => item.id === "s-machine");
    assert.equal(machineFiltered?.title, "", "system-reminder titles must be suppressed");

    // Project report + project detail with multi-model session and cross-provider Paseo merging
    const projectBuckets: Record<string, UsageBucket> = {
      ...state.buckets,
      [b(current, "agy", "gemini-fixture", "project-a")]: bucket(2, 100, 50, 900, 0, 0),
      [b(current, "claude", "claude-sonnet-4-6", "project-a")]: bucket(1, 200, 40, 600, 0, 0),
      [b(current, "claude", "claude-opus-4-6", "project-a")]: bucket(1, 300, 60, 800, 0, 0),
    };
    const projectState: ScanState = {
      ...localAndRemoteState,
      buckets: projectBuckets,
      sessions: {
        ...localAndRemoteState.sessions,
        "claude\u0001claude-prev-1": {
          s: sessionStart + 1000,
          e: sessionStart + 15_000,
          r: 2,
          i: 500,
          o: 100,
          cr: 1400,
          cw: 0,
          rz: 0,
          cost: 0,
          credits: 0,
          p: "project-a",
          models: {
            "claude-sonnet-4-6": [200, 40, 600, 0],
            "claude-opus-4-6": [300, 60, 800, 0],
          },
        },
        "agy\u0001agy-sess-1": {
          s: sessionStart + 2000,
          e: sessionStart + 20_000,
          r: 2,
          i: 100,
          o: 50,
          cr: 900,
          cw: 0,
          rz: 0,
          cost: 0,
          credits: 0,
          p: "project-a",
          models: {
            "gemini-fixture": [100, 50, 900, 0],
          },
        },
      },
    };
    const projectsReport = buildProjectsReport(projectState, "7d", undefined, allEnabled, null, undefined, undefined, titles);
    const projA = projectsReport.projects.find((item) => item.project === "project-a");
    assert.ok(projA, "project-a must be present in projects report");
    assert.equal(projA.models.length >= 3, true, "project-a must aggregate all models");

    const projDetail = buildProjectDetailReport(projectState, "project-a", "7d", undefined, allEnabled, null, undefined, undefined, titles);
    assert.ok(projDetail.summary);
    const mergedPaseoChat = projDetail.sessions.find((item) => item.id === "agent-1");
    assert.ok(mergedPaseoChat, "cross-provider Paseo conversation must merge by paseoId");
    assert.equal(mergedPaseoChat.title, "Paseo Agy Title");
    assert.equal(mergedPaseoChat.models?.length, 3, "merged conversation must list models from both claude and agy");
    assert.deepEqual(mergedPaseoChat.agents?.slice().sort(), ["agy", "claude"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }

  const claudeRoot = await mkdtemp(join(tmpdir(), "agent-usage-claude-title-"));
  try {
    const claudeFile = join(claudeRoot, "sess-custom.jsonl");
    const tsIso = new Date(sessionStart).toISOString();
    const userRow = JSON.stringify({
      type: "user",
      sessionId: "sess-custom",
      timestamp: tsIso,
      message: { role: "user", content: "Initial long user prompt" },
    });
    const assistantRow = JSON.stringify({
      type: "assistant",
      sessionId: "sess-custom",
      timestamp: tsIso,
      cwd: "/workspace/acme",
      message: {
        id: "msg-1",
        model: "claude-sonnet-4-6",
        usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 400, cache_creation_input_tokens: 0 },
      },
    });
    const customRow = JSON.stringify({
      type: "custom-title",
      customTitle: "Renamed Claude Session",
      sessionId: "sess-custom",
    });
    await writeFile(claudeFile, `${userRow}\n${assistantRow}\n`);
    const scanState: ScanState = { ...state, buckets: {}, sessions: {}, files: {}, recent: {} };
    await scanClaudeFile(scanState, claudeFile);
    assert.equal(scanState.sessions["claude\u0001sess-custom"]?.title, "Initial long user prompt");

    // Simulate legacy FileState from before customTitleChecked existed and append custom-title.
    delete scanState.files[claudeFile]!.customTitleChecked;
    await writeFile(claudeFile, `${userRow}\n${assistantRow}\n${customRow}\n`);
    await scanClaudeFile(scanState, claudeFile);
    assert.equal(scanState.sessions["claude\u0001sess-custom"]?.title, "Renamed Claude Session");

    // Simulate already-scanned file at EOF without customTitleChecked (tail backfill).
    const eofState: ScanState = {
      ...scanState,
      sessions: {
        "claude\u0001sess-custom": {
          ...scanState.sessions["claude\u0001sess-custom"]!,
          title: "Initial long user prompt",
        },
      },
      files: {
        [claudeFile]: {
          ...scanState.files[claudeFile]!,
          customTitle: undefined,
          customTitleChecked: undefined,
        },
      },
    };
    await scanClaudeFile(eofState, claudeFile);
    assert.equal(eofState.sessions["claude\u0001sess-custom"]?.title, "Renamed Claude Session");
  } finally {
    await rm(claudeRoot, { recursive: true, force: true });
  }
}

void checkPaseoTitlesAndCacheRate()
  .then(() => {
    console.log("report checks passed");
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
