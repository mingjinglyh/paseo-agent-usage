import { useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { UsageProjectSummary, UsageSessionItem } from "../../shared/usage";
import { agentColor, agentShort, COST_COLOR, TOKEN_COLORS } from "../agents";
import { cacheHitRate } from "../dashboard-data";
import { useProjectDetail, useProjectsReport } from "../data";
import { formatCount, formatDurationMs, formatTokens, formatUsd } from "../format";
import { Empty, InlineBar, LedgerStrip, MetricSwitch, type LedgerCell } from "../visuals";
import { SessionModelsList, sessionModelTokensSummary } from "./session-models";
import { percentText, pick, topSessionLabel, type CardProps } from "./shared";

type ProjectSort = "tokens" | "cost" | "sessions" | "requests";
type SessionSort = "tokens" | "recent" | "cache" | "cost";

const PROJECT_PAGE_SIZE = 20;
const SESSION_PAGE_SIZE = 20;

function projectBaseName(projectPath: string, locale: CardProps["locale"]): string {
  if (!projectPath) return pick(locale, "未知项目", "Unknown project");
  const parts = projectPath.split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) ?? projectPath;
}

function formatSessionWindow(start: number, end: number, locale: CardProps["locale"]): string {
  const tag = locale === "zh" ? "zh-CN" : "en-US";
  const fmt = (ts: number) =>
    new Date(ts).toLocaleString(tag, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  if (!end || end <= start) return fmt(start);
  return `${fmt(start)} – ${fmt(end)}`;
}

export function ProjectExplorerCard({ theme, locale, compact, scopeFilter }: CardProps) {
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [projectSearch, setProjectSearch] = useState("");
  const [projectSort, setProjectSort] = useState<ProjectSort>("tokens");
  const [projectPage, setProjectPage] = useState(0);

  const [sessionSearch, setSessionSearch] = useState("");
  const [sessionSort, setSessionSort] = useState<SessionSort>("tokens");
  const [sessionPage, setSessionPage] = useState(0);
  const [expandedSessions, setExpandedSessions] = useState<Record<string, boolean>>({});
  const [expandAllModels, setExpandAllModels] = useState(false);

  const range = scopeFilter?.range ?? "7d";
  const origin = scopeFilter?.origin;
  const custom = scopeFilter?.custom;
  const agent = scopeFilter?.agent;

  const projectsQuery = useProjectsReport(range, origin, custom, agent, true);
  const detailQuery = useProjectDetail(selectedProject ?? "", range, origin, custom, agent, selectedProject !== null);

  const projects = projectsQuery.data?.projects ?? [];

  const filteredProjects = useMemo(() => {
    const query = projectSearch.trim().toLowerCase();
    const list = query
      ? projects.filter((item) => {
          const name = projectBaseName(item.project, locale).toLowerCase();
          return item.project.toLowerCase().includes(query) || name.includes(query);
        })
      : projects;
    return [...list].sort((a, b) => {
      if (projectSort === "cost") return b.costUsd - a.costUsd || b.totalTokens - a.totalTokens;
      if (projectSort === "sessions") return b.sessionCount - a.sessionCount || b.totalTokens - a.totalTokens;
      if (projectSort === "requests") return b.requests - a.requests || b.totalTokens - a.totalTokens;
      return b.totalTokens - a.totalTokens;
    });
  }, [projects, projectSearch, projectSort, locale]);

  if (selectedProject !== null) {
    const summary = detailQuery.data?.summary ?? projects.find((item) => item.project === selectedProject) ?? null;
    const allSessions = detailQuery.data?.sessions ?? [];
    const filteredSessions = useMemoSessions(allSessions, sessionSearch, sessionSort);
    const totalPages = Math.max(1, Math.ceil(filteredSessions.length / SESSION_PAGE_SIZE));
    const currentPage = Math.min(sessionPage, totalPages - 1);
    const visibleSessions = filteredSessions.slice(currentPage * SESSION_PAGE_SIZE, (currentPage + 1) * SESSION_PAGE_SIZE);
    const summaryHit = summary ? cacheHitRate(summary) : null;

    const cells: LedgerCell[] = summary
      ? [
          {
            key: "tokens",
            label: pick(locale, "总 Token", "Total tokens"),
            value: formatTokens(summary.totalTokens),
            sub: pick(locale, `缓存读 ${formatTokens(summary.cacheRead)}`, `Cache read ${formatTokens(summary.cacheRead)}`),
          },
          {
            key: "cache",
            label: pick(locale, "缓存命中", "Cache hit"),
            value: percentText(summaryHit, 1),
            sub: pick(locale, `新输入 ${formatTokens(summary.input)}`, `New input ${formatTokens(summary.input)}`),
          },
          {
            key: "cost",
            label: pick(locale, "成本", "Cost"),
            value: summary.costSource === "unpriced" ? pick(locale, "未定价", "Unpriced") : formatUsd(summary.costUsd),
            sub: summary.cacheSavingsUsd > 0 ? pick(locale, `缓存省 ${formatUsd(summary.cacheSavingsUsd)}`, `Saved ${formatUsd(summary.cacheSavingsUsd)}`) : undefined,
          },
          {
            key: "sessions",
            label: pick(locale, "对话数", "Conversations"),
            value: `${allSessions.length}`,
            sub: `${formatCount(summary.requests)} ${pick(locale, "次请求", "req")}`,
          },
        ]
      : [];

    const modelPeak = Math.max(1, ...(summary?.models ?? []).map((item) => item.totalTokens));
    const projectTokenTotal = Math.max(1, summary?.totalTokens ?? 1);

    return (
      <View style={{ gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSelectedProject(null);
              setSessionSearch("");
              setSessionPage(0);
              setExpandedSessions({});
            }}
            style={{
              paddingHorizontal: 9,
              paddingVertical: 4,
              borderRadius: 6,
              backgroundColor: theme.colors.surface2,
              borderWidth: 1,
              borderColor: theme.colors.border,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: "600", color: theme.colors.foreground }}>
              {pick(locale, "← 返回全部项目", "← All projects")}
            </Text>
          </Pressable>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: "700", color: theme.colors.foreground }}>
              {projectBaseName(selectedProject, locale)}
            </Text>
            <Text numberOfLines={1} style={{ fontSize: 10, color: theme.colors.foregroundMuted }}>
              {selectedProject || pick(locale, "未知工作区路径", "Unknown path")}
            </Text>
          </View>
        </View>

        {cells.length > 0 ? <LedgerStrip theme={theme} cells={cells} compact={compact} locale={locale} /> : null}

        {summary && summary.models.length > 0 ? (
          <View style={{ gap: 6, padding: 10, borderRadius: 8, backgroundColor: theme.colors.surface0, borderWidth: 1, borderColor: theme.colors.border }}>
            <Text style={{ fontSize: 11, fontWeight: "600", color: theme.colors.foreground }}>
              {pick(locale, `项目内模型用量（${summary.models.length} 个）`, `Models in this project (${summary.models.length})`)}
            </Text>
            {summary.models.map((item) => {
              const hit = cacheHitRate(item);
              const share = Math.round((item.totalTokens / projectTokenTotal) * 100);
              return (
                <View key={`${item.agent}\u0001${item.model}`} style={{ gap: 3, paddingTop: 4, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: agentColor(item.agent) }} />
                    <Text numberOfLines={1} style={{ flex: 1, minWidth: 120, fontSize: 11, fontWeight: "600", color: theme.colors.foreground }}>
                      {item.model}
                    </Text>
                    <Text style={{ fontSize: 9, color: theme.colors.foregroundMuted }}>{agentShort(item.agent)}</Text>
                    <Text style={{ fontSize: 11, fontWeight: "700", color: theme.colors.foreground, fontVariant: ["tabular-nums"] }}>
                      {formatTokens(item.totalTokens)}
                    </Text>
                    <Text style={{ width: 34, textAlign: "right", fontSize: 9, color: theme.colors.foregroundMuted, fontVariant: ["tabular-nums"] }}>
                      {`${share}%`}
                    </Text>
                  </View>
                  <InlineBar theme={theme} value={item.totalTokens} max={modelPeak} color={agentColor(item.agent)} height={4} />
                  <Text style={{ fontSize: 9, color: theme.colors.foregroundMuted, fontVariant: ["tabular-nums"] }}>
                    {[
                      `${formatCount(item.requests)} ${pick(locale, "次", "req")}`,
                      `${pick(locale, "新入", "In")} ${formatTokens(item.input)}`,
                      `${pick(locale, "输出", "Out")} ${formatTokens(item.output)}`,
                      `${pick(locale, "缓读", "CR")} ${formatTokens(item.cacheRead)}`,
                      ...(item.cacheWrite > 0 ? [`${pick(locale, "缓写", "CW")} ${formatTokens(item.cacheWrite)}`] : []),
                    ].join(" · ")}
                    {" · "}
                    <Text style={{ color: TOKEN_COLORS.cacheRead, fontWeight: "600" }}>
                      {`${pick(locale, "缓存", "Cache")} ${percentText(hit, 1)}`}
                    </Text>
                    {" · "}
                    {item.costSource === "unpriced" ? pick(locale, "未定价", "Unpriced") : formatUsd(item.costUsd)}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : null}

        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
            <Text style={{ fontSize: 11, fontWeight: "600", color: theme.colors.foreground }}>
              {pick(locale, `项目对话明细（${filteredSessions.length} 个）`, `Conversations (${filteredSessions.length})`)}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <MetricSwitch
                theme={theme}
                value={sessionSort}
                options={[
                  { value: "tokens", label: pick(locale, "按用量", "Tokens") },
                  { value: "recent", label: pick(locale, "按最近", "Recent") },
                  { value: "cache", label: pick(locale, "按缓存", "Cache") },
                  { value: "cost", label: pick(locale, "按成本", "Cost") },
                ]}
                onChange={(next) => {
                  setSessionSort(next);
                  setSessionPage(0);
                }}
                compact
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => setExpandAllModels((prev) => !prev)}
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 4,
                  backgroundColor: expandAllModels ? theme.colors.surface2 : "transparent",
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                }}
              >
                <Text style={{ fontSize: 10, color: theme.colors.foreground }}>
                  {expandAllModels ? pick(locale, "收起全部模型", "Collapse models") : pick(locale, "展开全部模型", "Expand models")}
                </Text>
              </Pressable>
            </View>
          </View>

          <TextInput
            value={sessionSearch}
            onChangeText={(value) => {
              setSessionSearch(value);
              setSessionPage(0);
            }}
            placeholder={pick(locale, "搜索对话标题或模型名…", "Filter by title or model…")}
            placeholderTextColor={theme.colors.foregroundMuted}
            style={{
              borderRadius: 6,
              backgroundColor: theme.colors.surface0,
              borderWidth: 1,
              borderColor: theme.colors.border,
              paddingHorizontal: 10,
              paddingVertical: 6,
              fontSize: 11,
              color: theme.colors.foreground,
            }}
          />

          {detailQuery.isLoading && allSessions.length === 0 ? (
            <Empty theme={theme} text={pick(locale, "正在加载项目对话明细…", "Loading project conversations…")} />
          ) : visibleSessions.length === 0 ? (
            <Empty theme={theme} text={pick(locale, "当前时间范围内没有匹配的对话。", "No matching conversations in this range.")} />
          ) : (
            <View style={{ gap: 2 }}>
              {visibleSessions.map((session, index) => {
                const models = session.models ?? [];
                const isMultiModel = models.length > 1;
                const isExpanded = expandedSessions[session.id] ?? (expandAllModels || isMultiModel);
                const hit = cacheHitRate(session);
                const agentsList = session.agents && session.agents.length > 0 ? session.agents : [session.agent];
                return (
                  <View
                    key={session.id}
                    style={{
                      paddingVertical: 8,
                      borderTopWidth: index === 0 ? 0 : 1,
                      borderTopColor: theme.colors.border,
                      gap: 4,
                    }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        setExpandedSessions((prev) => ({
                          ...prev,
                          [session.id]: !isExpanded,
                        }))
                      }
                      style={{ gap: 3 }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <Text style={{ width: 18, textAlign: "right", fontSize: 10, color: theme.colors.foregroundMuted, fontVariant: ["tabular-nums"] }}>
                          {currentPage * SESSION_PAGE_SIZE + index + 1}
                        </Text>
                        <Text numberOfLines={1} style={{ flex: 1, fontSize: 11, fontWeight: "600", color: theme.colors.foreground }}>
                          {topSessionLabel(session)}
                        </Text>
                        {isMultiModel ? (
                          <View style={{ paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, backgroundColor: theme.colors.surface2 }}>
                            <Text style={{ fontSize: 9, color: theme.colors.accent, fontWeight: "600" }}>
                              {pick(locale, `${models.length} 模型`, `${models.length} models`)}
                            </Text>
                          </View>
                        ) : null}
                        {session.inRangeOnly === false ? (
                          <View style={{ paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, backgroundColor: theme.colors.surface2 }}>
                            <Text style={{ fontSize: 9, color: theme.colors.foregroundMuted }}>
                              {pick(locale, "跨时段", "Multi-day")}
                            </Text>
                          </View>
                        ) : null}
                        <Text style={{ fontSize: 11, fontWeight: "700", color: theme.colors.foreground, fontVariant: ["tabular-nums"] }}>
                          {formatTokens(session.totalTokens)}
                        </Text>
                        <Text style={{ fontSize: 10, color: theme.colors.foregroundMuted }}>{isExpanded ? "▾" : "▸"}</Text>
                      </View>
                      <Text numberOfLines={1} style={{ marginLeft: 24, fontSize: 9, color: theme.colors.foregroundMuted }}>
                        {[
                          formatSessionWindow(session.start, session.end, locale),
                          formatDurationMs(session.durationMs),
                          `${formatCount(session.requests)} ${pick(locale, "次", "req")}`,
                        ].join(" · ")}
                        {" · "}
                        <Text style={{ color: TOKEN_COLORS.cacheRead, fontWeight: "600", fontVariant: ["tabular-nums"] }}>
                          {`${pick(locale, "缓存", "Cache")} ${percentText(hit, 1)}`}
                        </Text>
                        {" · "}
                        <Text style={{ color: COST_COLOR, fontVariant: ["tabular-nums"] }}>
                          {session.costSource === "unpriced" ? pick(locale, "未定价", "Unpriced") : formatUsd(session.costUsd)}
                        </Text>
                        {" · "}
                        {agentsList.map(agentShort).join(" + ")}
                      </Text>
                      {!isExpanded && models.length > 0 ? (
                        <Text numberOfLines={1} style={{ marginLeft: 24, fontSize: 9, color: theme.colors.foregroundMuted }}>
                          {sessionModelTokensSummary(models)}
                        </Text>
                      ) : null}
                    </Pressable>
                    {isExpanded ? (
                      <View style={{ marginLeft: 24 }}>
                        <SessionModelsList session={session} theme={theme} locale={locale} />
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}

          {totalPages > 1 ? (
            <PagerRow theme={theme} locale={locale} page={currentPage} totalPages={totalPages} onChange={setSessionPage} />
          ) : null}

          <Text style={{ fontSize: 10, color: theme.colors.foregroundMuted }}>
            {pick(
              locale,
              "默认自动展开切换过多个模型的对话；标记「跨时段」表示对话起止跨越所选时间范围，展示为该对话全生命周期用量。",
              "Conversations using multiple models expand automatically; Multi-day indicates sessions spanning outside the selected window (showing full session totals).",
            )}
          </Text>
        </View>
      </View>
    );
  }

  const totalProjectsPages = Math.max(1, Math.ceil(filteredProjects.length / PROJECT_PAGE_SIZE));
  const currentProjectsPage = Math.min(projectPage, totalProjectsPages - 1);
  const visibleProjects = filteredProjects.slice(currentProjectsPage * PROJECT_PAGE_SIZE, (currentProjectsPage + 1) * PROJECT_PAGE_SIZE);
  const peakProject = Math.max(1, ...filteredProjects.map((item) => item.totalTokens));
  const grandTotalTokens = filteredProjects.reduce((acc, item) => acc + item.totalTokens, 0);
  const grandSessions = filteredProjects.reduce((acc, item) => acc + item.sessionCount, 0);

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
        <Text style={{ fontSize: 10, color: theme.colors.foregroundMuted }}>
          {pick(
            locale,
            `共 ${filteredProjects.length} 个项目 · 合计 ${formatTokens(grandTotalTokens)} · ${grandSessions} 个对话`,
            `${filteredProjects.length} projects · ${formatTokens(grandTotalTokens)} · ${grandSessions} conversations`,
          )}
        </Text>
        <MetricSwitch
          theme={theme}
          value={projectSort}
          options={[
            { value: "tokens", label: pick(locale, "按 Token", "Tokens") },
            { value: "cost", label: pick(locale, "按成本", "Cost") },
            { value: "sessions", label: pick(locale, "按对话数", "Chats") },
            { value: "requests", label: pick(locale, "按请求", "Req") },
          ]}
          onChange={(next) => {
            setProjectSort(next);
            setProjectPage(0);
          }}
          compact
        />
      </View>

      <TextInput
        value={projectSearch}
        onChangeText={(value) => {
          setProjectSearch(value);
          setProjectPage(0);
        }}
        placeholder={pick(locale, "搜索项目名称或路径…", "Filter projects by name or path…")}
        placeholderTextColor={theme.colors.foregroundMuted}
        style={{
          borderRadius: 6,
          backgroundColor: theme.colors.surface0,
          borderWidth: 1,
          borderColor: theme.colors.border,
          paddingHorizontal: 10,
          paddingVertical: 6,
          fontSize: 11,
          color: theme.colors.foreground,
        }}
      />

      {projectsQuery.isLoading && projects.length === 0 ? (
        <Empty theme={theme} text={pick(locale, "正在加载项目统计…", "Loading project statistics…")} />
      ) : visibleProjects.length === 0 ? (
        <Empty theme={theme} text={pick(locale, "当前时间范围内没有项目用量。", "No project usage in this range.")} />
      ) : (
        <View style={{ gap: 2 }}>
          {visibleProjects.map((project, index) => {
            const hit = cacheHitRate(project);
            const modelsPreview = project.models
              .slice(0, 3)
              .map((m) => m.model)
              .join(" · ");
            const extraModels = project.models.length > 3 ? ` +${project.models.length - 3}` : "";
            return (
              <Pressable
                key={project.project || "__unknown__"}
                accessibilityRole="button"
                onPress={() => {
                  setSelectedProject(project.project);
                  setSessionSearch("");
                  setSessionPage(0);
                  setExpandedSessions({});
                }}
                style={{
                  paddingVertical: 8,
                  gap: 4,
                  borderTopWidth: index === 0 ? 0 : 1,
                  borderTopColor: theme.colors.border,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Text style={{ width: 20, textAlign: "right", fontSize: 10, color: theme.colors.foregroundMuted, fontVariant: ["tabular-nums"] }}>
                    {currentProjectsPage * PROJECT_PAGE_SIZE + index + 1}
                  </Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                      {projectBaseName(project.project, locale)}
                    </Text>
                    <Text numberOfLines={1} style={{ fontSize: 9, color: theme.colors.foregroundMuted }}>
                      {project.project || pick(locale, "未知工作区路径", "Unknown path")}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.foreground, fontVariant: ["tabular-nums"] }}>
                      {formatTokens(project.totalTokens)}
                    </Text>
                    <Text style={{ fontSize: 9, color: theme.colors.accent }}>
                      {pick(locale, "查看明细 →", "Details →")}
                    </Text>
                  </View>
                </View>
                <View style={{ marginLeft: 26 }}>
                  <InlineBar theme={theme} value={project.totalTokens} max={peakProject} color={TOKEN_COLORS.cacheRead} height={4} />
                </View>
                <Text numberOfLines={1} style={{ marginLeft: 26, fontSize: 9, color: theme.colors.foregroundMuted }}>
                  {[
                    `${project.sessionCount} ${pick(locale, "对话", "chats")}`,
                    `${formatCount(project.requests)} ${pick(locale, "次", "req")}`,
                  ].join(" · ")}
                  {" · "}
                  <Text style={{ color: TOKEN_COLORS.cacheRead, fontWeight: "600", fontVariant: ["tabular-nums"] }}>
                    {`${pick(locale, "缓存", "Cache")} ${percentText(hit, 1)}`}
                  </Text>
                  {" · "}
                  <Text style={{ color: COST_COLOR, fontVariant: ["tabular-nums"] }}>
                    {project.costSource === "unpriced" ? pick(locale, "未定价", "Unpriced") : formatUsd(project.costUsd)}
                  </Text>
                  {project.agents.length > 0 ? ` · ${project.agents.map(agentShort).join(" / ")}` : ""}
                  {modelsPreview ? ` · ${modelsPreview}${extraModels}` : ""}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {totalProjectsPages > 1 ? (
        <PagerRow theme={theme} locale={locale} page={currentProjectsPage} totalPages={totalProjectsPages} onChange={setProjectPage} />
      ) : null}
    </View>
  );
}

function useMemoSessions(sessions: readonly UsageSessionItem[], search: string, sort: SessionSort): UsageSessionItem[] {
  return useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = query
      ? sessions.filter((item) => {
          const label = topSessionLabel(item).toLowerCase();
          const hasModel = (item.models ?? []).some((m) => m.model.toLowerCase().includes(query));
          return label.includes(query) || hasModel;
        })
      : sessions;
    return [...list].sort((a, b) => {
      if (sort === "recent") return b.end - a.end || b.totalTokens - a.totalTokens;
      if (sort === "cache") return (cacheHitRate(b) ?? -1) - (cacheHitRate(a) ?? -1) || b.totalTokens - a.totalTokens;
      if (sort === "cost") return b.costUsd - a.costUsd || b.totalTokens - a.totalTokens;
      return b.totalTokens - a.totalTokens;
    });
  }, [sessions, search, sort]);
}

function PagerRow({
  theme,
  locale,
  page,
  totalPages,
  onChange,
}: {
  theme: CardProps["theme"];
  locale: CardProps["locale"];
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingTop: 6 }}>
      <Text
        accessibilityRole="button"
        onPress={page > 0 ? () => onChange(page - 1) : undefined}
        style={{ fontSize: 10, color: page > 0 ? theme.colors.foreground : theme.colors.foregroundMuted }}
      >
        {pick(locale, "← 上一页", "← Prev")}
      </Text>
      <Text style={{ fontSize: 10, color: theme.colors.foregroundMuted }}>{`${page + 1} / ${totalPages}`}</Text>
      <Text
        accessibilityRole="button"
        onPress={page < totalPages - 1 ? () => onChange(page + 1) : undefined}
        style={{ fontSize: 10, color: page < totalPages - 1 ? theme.colors.foreground : theme.colors.foregroundMuted }}
      >
        {pick(locale, "下一页 →", "Next →")}
      </Text>
    </View>
  );
}
