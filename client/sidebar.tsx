import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Text } from "react-native";
import { COST_COLOR, TOKEN_COLORS } from "./agents";
import { cacheHitRate } from "./dashboard-data";
import { useUsageReport } from "./data";
import { formatTokens, formatUsd } from "./format";
import { useI18n } from "./i18n";
import { AGENT_USAGE_ICON } from "./icons";
import { percentText } from "./views/shared";

export function UsageSidebarItem({ currentScreen, openScreen, theme }: PluginSidebarItemProps) {
  useI18n();
  const query = useUsageReport("today");
  const totals = query.data?.totals;
  const tokens = totals ? totals.input + totals.output + totals.cacheRead + totals.cacheWrite : 0;
  const hit = totals ? cacheHitRate(totals) : null;
  const costUsd = totals?.costUsd ?? 0;
  return (
    <SidebarRow
      icon={{ svg: AGENT_USAGE_ICON }}
      label="Agent Usage"
      active={currentScreen?.screenId === "usage"}
      trailing={
        tokens > 0 ? (
          <Text numberOfLines={1} style={{ fontSize: 11, color: theme.colors.foregroundMuted, fontVariant: ["tabular-nums"] }}>
            {formatTokens(tokens)}
            {hit !== null ? (
              <>
                {" · "}
                <Text style={{ color: TOKEN_COLORS.cacheRead }}>{percentText(hit, 1)}</Text>
              </>
            ) : null}
            {costUsd > 0 ? (
              <>
                {" · "}
                <Text style={{ color: COST_COLOR }}>{formatUsd(costUsd)}</Text>
              </>
            ) : null}
          </Text>
        ) : undefined
      }
      onPress={() => openScreen({ screenId: "usage" })}
    />
  );
}
