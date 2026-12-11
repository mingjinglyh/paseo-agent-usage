import { Text, View } from "react-native";
import type { UsageSessionItem, UsageSessionModelItem } from "../../shared/usage";
import { agentColor, agentShort, TOKEN_COLORS } from "../agents";
import { cacheHitRate } from "../dashboard-data";
import { formatTokens, formatUsd } from "../format";
import { InlineBar, type Theme } from "../visuals";
import { percentText, pick } from "./shared";
import type { Locale } from "../dashboard-model";

export function sessionModelTokensSummary(models: readonly UsageSessionModelItem[] | undefined): string {
  if (!models || models.length === 0) return "";
  return models.map((item) => `${item.model} (${formatTokens(item.totalTokens)})`).join(" · ");
}

export function SessionModelsList({
  session,
  theme,
  locale,
}: {
  session: Pick<UsageSessionItem, "models" | "totalTokens">;
  theme: Theme;
  locale: Locale;
}) {
  const models = session.models ?? [];
  if (models.length === 0) {
    return (
      <Text style={{ fontSize: 10, color: theme.colors.foregroundMuted, paddingTop: 4 }}>
        {pick(locale, "该旧版缓存会话暂无分模型明细（点击刷新或重扫后可用）。", "No per-model breakdown in legacy cache (refresh or rescan to populate).")}
      </Text>
    );
  }
  const peak = Math.max(1, ...models.map((item) => item.totalTokens));
  const total = Math.max(1, session.totalTokens);
  return (
    <View
      style={{
        marginTop: 6,
        padding: 8,
        borderRadius: 6,
        backgroundColor: theme.colors.surface0,
        borderWidth: 1,
        borderColor: theme.colors.border,
        gap: 6,
      }}
    >
      {models.map((item) => {
        const hit = cacheHitRate(item);
        const share = Math.round((item.totalTokens / total) * 100);
        return (
          <View key={`${item.agent}\u0001${item.model}`} style={{ gap: 3 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: agentColor(item.agent) }} />
              <Text numberOfLines={1} style={{ flex: 1, minWidth: 120, fontSize: 10, fontWeight: "600", color: theme.colors.foreground }}>
                {item.model}
              </Text>
              <Text style={{ fontSize: 9, color: theme.colors.foregroundMuted }}>{agentShort(item.agent)}</Text>
              <Text style={{ fontSize: 10, fontWeight: "700", color: theme.colors.foreground, fontVariant: ["tabular-nums"] }}>
                {formatTokens(item.totalTokens)}
              </Text>
              <Text style={{ width: 32, textAlign: "right", fontSize: 9, color: theme.colors.foregroundMuted, fontVariant: ["tabular-nums"] }}>
                {`${share}%`}
              </Text>
            </View>
            <InlineBar theme={theme} value={item.totalTokens} max={peak} color={agentColor(item.agent)} height={3} />
            <Text style={{ fontSize: 9, color: theme.colors.foregroundMuted, fontVariant: ["tabular-nums"] }}>
              {[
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
  );
}
