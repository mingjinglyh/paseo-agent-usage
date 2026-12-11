# Agent Usage

在 Paseo 中查看各编码 Agent 的本地用量统计。

数据源（在 daemon 所在机器本地读取；远端机器数据经 SSH 采集，见下文）：

- Claude Code：`~/.claude/projects`（含 subagents）
- Codex：`~/.codex/sessions` 与 `~/.codex/archived_sessions`
- OpenCode：`~/.local/share/opencode/opencode.db`（通过 node:sqlite 只读；自动识别 1.x 的 `session`/`message` 与 2.x 的 `session_v2`/`session_message`，迁移期间按消息 ID 去重；reasoning token 计入输出，与计费口径一致）
- Antigravity CLI（agy）：通过 Node 22.5+ 的 node:sqlite 只读访问 `~/.gemini/antigravity-cli/conversations/*.db` 的生成元数据和步骤时间戳，以及会话索引中的工作区路径。仅统计可读取的数据库中保留的调用，思考 Token 已计入输出，账单金额不可用。
- Pi：`~/.pi/agent/sessions`（含 forks 与子会话目录；跨文件按消息去重，fork 复制段不重复计）
- Codebuddy Code：`~/.codebuddy/projects`（含 `subagents/` 子目录；读取每行 `providerData.usage`，`inputTokens` 含缓存读取部分，已拆出为 cacheRead 以免重复计数，且 cacheRead 不超过 inputTokens；reasoning token 单独记录；日志不含成本与 cache-write 字段，故 cost 与 cacheWrite 均记为 0。父会话与 subagent 的 message id 不重叠——已用真实日志核对无重叠，跨文件账本留作后续）

界面：侧边栏底部「用量」行显示今日 token；点击打开全屏看板。看板包含 6 个预设页（总览、构成、效率、节奏、会话、对比），也支持自定义页面（空白新建或复制当前页，改名、排序、隐藏、删除；自定义页只在聚合视图生效，Agent 视图复用预设页）。每张图表都是卡片，可上移/下移、整行/半宽、隐藏或移除，布局按页面保存在本机偏好里。

- 看板顶部展示可关闭的「开源共创」横幅，可直接前往 GitHub 提 Issue 或提 PR；关闭状态会持久化并永久隐藏该横幅，配置页仍保留按问题、功能需求和 Agent 接入分类的 Issue 模板入口
- 顶部用紧凑工具栏提供设备选择（聚合 / 本机 / 各远端）、Agent 选择（总览 + Claude Code / Codex / OpenCode / Pi / Antigravity (agy) / Codebuddy Code）、时间范围与粒度；页面内的页签和卡片负责分析内容
- 总览：用量脉搏、趋势（全部/非缓存 Token 堆叠、请求、成本、7 日预测）、周期对比、异常日、Agent 份额、主机对比
- 构成：Token 构成、模型/项目排行与集中度、Agent × 模型、项目 × Agent、矩形占比
- 效率：缓存命中率、缓存读写、请求均量、输入输出结构、模型效率象限、成本趋势/效率、累计曲线
- 节奏：年历热力图、星期 × 小时打卡、24 小时画像、星期画像、活跃度与连续天数、时段 × Agent
- 会话：会话散点、时长/Token 分布、Top 会话、会话泳道、请求大小、近期速率、分页会话明细与请求日志
- 对比：Agent 雷达、月度预算燃烧率与月末预测、数据覆盖与主机同步状态
- 图表交互：点按图表查看当期明细；卡片标题旁的圆圈问号可悬浮/点按查看说明；列表默认 Top 5/6，可展开；成本卡与预算卡优先采用日志上报成本，未上报模型及未上报调用按内置 API 费率表估算并展示缓存节省（`:free` / `-free` 优先计为 $0，未知新版本保持未定价；未定价模型及缺少模型明细的旧版会话缓存会在 UI 显式提示，可在配置页自定义单价，旧会话需重扫补齐模型明细）；自定义范围的日期选择器默认收起，点“编辑日期”展开
- 会话明细按会话 ID 聚合，单个 Agent 展示最近 200 个；请求日志底层每个 Agent 保留约 400 条、报告最多展示 120 条；两者每页 20 条。本机会话优先展示 Paseo 会话标题（回退至 Antigravity 会话摘要标题或日志首条用户消息），并在 Top 会话与会话明细中展示每个会话的缓存命中率

刷新机制：首次扫描全量历史日志（本机约 30 秒，其间页面显示扫描进度），之后按文件增量刷新（约 1~2 秒），agy 按会话逐库刷新以同步数据库修订并保留已删除会话的归档；单个活跃日志文件缩容时仅局部重扫该文件而不清空已归档历史；Agent 回合结束后会自动触发防抖增量刷新。插件升级保持 v13 缓存兼容，不丢弃既有归档。会话索引最多保留 8000 个最近会话（超出按会话末次活动时间淘汰）。

配置（用量页右上角「配置」或 Paseo 设置 → 插件）：

- **通用**：界面语言（跟随系统 / 中文 / English，自动检测系统语言）与**定时刷新**（关闭 / 5 分钟 / 15 分钟 / **30 分钟（默认）** / 1 小时 / 6 小时 / 24 小时；定时自动扫描本地日志并同步远端主机）；还可自定义**本机标签**（设备选择器与请求日志里默认「本机」的显示名称，留空恢复默认，仅保存于本机偏好文件）、**默认时间范围与趋势粒度**（打开用量页时的初始范围/粒度，如「当日 + 小时」「近 7 天 + 月」等，未设置时为近 7 天 + 日）、**归档保留天数**（默认永久保留，可选永久保留或 30 / 92 / 180 / 365 天，用于控制源日志删除后的归档留存时长，并随 `--archive-retention-days` 下发给 SSH 远端采集器），以及**月度预算（USD，可选）**，用于预算卡的燃烧率与月末预测
- **模型定价**：为任意模型 ID 或前缀配置自定义单价（输入 / 输出 / 缓存读 / 缓存写，USD/1M Token）或别名映射（`mapTo`），保存后即时重算所有成本与预算卡，无需重扫日志；未定价模型会在设置页直接列出供一键配置
- **Agent 开关**：关闭的 Agent 不展示、不拉取
- **远端主机（SSH）**：增删改与测试连接

## 远端统计（SSH）

可以把其他机器上的用量一起统计进来。两种配置方式：

1. **可视化配置（推荐）**：用量页右上角「配置」入口，或 **Paseo 设置 → 插件 → Agent Usage**，在其中增删改 SSH 主机、测试连接；保存后新主机/变更主机会自动拉取
2. 手动编辑插件数据目录的 `hosts.json`（`~/.paseo/plugin-data/agent-usage-plugin/hosts.json`）：

```json
[
  { "name": "dev1", "target": "dev1" },
  { "name": "srv2", "target": "user@example.com", "passwordCommand": "security find-generic-password -s agent-usage-ssh-srv2 -w" }
]
```

- `target`：`~/.ssh/config` 别名或 `user@host`；认证默认走 SSH 密钥，也支持账号密码：`password` 字段（明文，注意文件权限）或更安全的 `passwordCommand`（从钥匙串/密码管理器取密码）
- 可选字段：`port`、`identityFile`、`nodePath`（远端 node 路径）、`cacheDir`（远端增量缓存目录）、`timeoutMs`、`enabled`
- 远端要求：无需安装任何额外软件，插件自动探测 JS 运行时（PATH / nvm / volta / fnm / asdf / homebrew 等常见位置，并尝试加载 `~/.nvm/nvm.sh`）；探测不到时才需要填 `nodePath`。SQLite 源需 Node ≥ 22.5，否则自动跳过；首次拉取为全量，之后增量
- 安全：插件不读取/解密任何远端凭据；远端只读日志，仅写一个小增量缓存（`~/.cache/agent-usage-plugin`）
- 界面：顶部「设备」选择器可切换聚合 / 单机视图（选择器下方会显示各机器的同步状态）；单 Agent 请求日志带设备来源标签

## 数据与权限

- 读取：本机（及各远端主机）的本地会话日志
- 写入：daemon 所在机器的插件数据目录（扫描状态与主机配置）；远端仅写增量缓存
- 网络：插件自身的网络访问只有版本更新检查（每小时最多一次，仅读取 fork 仓库 main 分支的公开 package.json 与 commit 元数据，来自 raw.githubusercontent.com、api.github.com，不发送任何数据）；SSH 采集通过系统 ssh 命令连接你配置的主机
- 不读取、不保存、不发送任何登录凭据；不发送 prompts、代码或日志内容到任何服务
- 支持 macOS 与 Linux；需要 Paseo 0.13.0-beta.1 或更高版本

---

# Agent Usage (English)

View local usage statistics for coding agents inside Paseo.

Data sources (read locally on the daemon host; remote machines are collected over SSH, see below):

- Claude Code: `~/.claude/projects` (including subagents)
- Codex: `~/.codex/sessions` and `~/.codex/archived_sessions`
- OpenCode: `~/.local/share/opencode/opencode.db` (read-only via node:sqlite; detects the 1.x `session`/`message` and 2.x `session_v2`/`session_message` layouts, deduplicating by message id during a migration; reasoning tokens count as output, matching the billing basis)
- Antigravity CLI (agy): reads only generation metadata and step timestamps from `~/.gemini/antigravity-cli/conversations/*.db` and workspace paths from the conversation index using node:sqlite on Node 22.5+. Usage reflects the calls retained in readable databases. Output includes thinking tokens. Billing amounts are unavailable.
- Pi: `~/.pi/agent/sessions` (including forks and sub-session directories; messages are deduplicated across files, so copied fork segments are not counted twice)
- Codebuddy Code: `~/.codebuddy/projects` (including `subagents/`; reads each row's `providerData.usage` — `inputTokens` includes the cache-read portion, split out as cacheRead to avoid double counting and capped at the reported input; reasoning tokens are tracked separately; logs carry no cost or cache-write field, so cost and cacheWrite are recorded as 0. Parent and subagent message ids are assumed not to overlap — checked against real logs and none do; a cross-file ledger is left for a follow-up)

Interface: the "Usage" row at the bottom of the sidebar shows today's tokens; clicking it opens a full-screen dashboard. The dashboard has six preset pages (Overview, Composition, Efficiency, Rhythm, Sessions, Compare) and supports custom pages (create blank or duplicate the current page, rename, reorder, hide, delete; custom pages live in the aggregate view, while the agent view reuses the preset pages). Every chart is a card that can move up/down, switch full/half width, hide or be removed; layouts are saved per page in local preferences.

- The dashboard header shows a dismissible open-source co-creation banner with direct GitHub issue and pull-request links; dismissal is persisted and hides the banner permanently, while Settings keeps the issue-template entries for bugs, feature requests, and new agents
- Device selector (aggregate / local / each remote), agent selector (overview + Claude Code / Codex / OpenCode / Pi / Antigravity (agy) / Codebuddy Code), range and granularity stay in a compact toolbar; page tabs and cards hold the analysis
- Overview: usage pulse, token-type stack / requests / cost / 7-day forecast trend, period comparison, outlier days, agent share, host comparison
- Composition: token mix, model/project ranking with concentration, agent × model and project × agent heatmaps, share map
- Efficiency: cache hit and cache read/write, tokens per request, input/output structure, model efficiency map, cost trend/efficiency, cumulative usage
- Rhythm: year calendar, weekday × hour punchcard, 24-hour profile, weekday profile, activity streak, hour × agent heatmap
- Sessions: duration/token scatter, distribution histograms, top sessions, swimlane, request-size histogram, recent pace, paginated session list and request log
- Compare: agent radar, monthly budget burn with month-end projection, data coverage and host sync state
- Chart interaction: tap a chart for that period's detail; the circled question mark next to each card title shows its description on hover or tap; lists show top 5/6 with expand; cost and budget cards use raw log-reported costs first and estimate unbilled models and unreported calls with a built-in API rate table plus cache savings (`:free` / `-free` models resolve to $0 before prefix lookup, unknown newer versions stay unpriced, and legacy sessions missing per-model breakdown are shown as Unpriced in the UI until rescanned; custom rates can be set in Settings); the custom-range calendar is collapsed behind "Edit dates"
- Sessions are grouped by session ID; one agent shows the latest 200 sessions, the request log keeps about 400 calls per agent and reports up to 120; both paginate 20 rows

Refresh: the first scan reads the full history (about 30 seconds locally, with progress shown on the page), after which files refresh incrementally (about 1-2 seconds). Each refresh updates present agy conversation databases individually while preserving archived history for deleted conversations; a single active log file shrinking rescans only that file without dropping archived history. A debounced incremental refresh triggers automatically when an agent turn ends. The cache stays compatible with v13 state without discarding existing archives. The session index keeps at most the 8,000 most recent sessions (older ones are evicted by last activity time).

Settings (the "Settings" entry at the top right of the usage page, or Paseo Settings → Plugins):

- **General**: interface language (follow system / Chinese / English, auto-detected) and **auto refresh** (off / 5 min / 15 min / **30 min (default)** / 1 hour / 6 hours / 24 hours; periodically scans local logs and syncs remote hosts); you can also set a custom **local device label** (the display name used instead of the default "本机 / Local" in the device selector and request log; leave empty to restore the default, stored only in the local preference file), a **default range and trend granularity** (the initial range/granularity when the usage page opens, such as "today + hour" or "last 7 days + month"; unset means last 7 days + day), **archive retention** (default Unlimited; options Unlimited or 30 / 92 / 180 / 365 days for keeping archived stats after source logs are deleted, forwarded to SSH remote collectors via `--archive-retention-days`), and an optional **monthly budget (USD)** driving the budget card burn rate and month-end projection
- **Model pricing**: configure custom per-model USD/1M token rates (`input`, `output`, `cacheRead`, `cacheWrite`) or alias mappings (`mapTo`) with live preview; changes take effect immediately across all cost and budget cards without rescanning logs, and recent unpriced models are surfaced for one-tap configuration
- **Agent toggles**: disabled agents are neither shown nor fetched
- **Remote hosts (SSH)**: add, edit, delete, and test connections

## Remote statistics (SSH)

Usage from other machines can be counted in as well. Two ways to configure it:

1. **Visual configuration (recommended)**: the "Settings" entry at the top right of the usage page, or **Paseo Settings → Plugins → Agent Usage**, to add, edit, delete SSH hosts and test connections; new or changed hosts are fetched automatically after saving
2. Edit `hosts.json` in the plugin data directory manually (`~/.paseo/plugin-data/agent-usage-plugin/hosts.json`):

```json
[
  { "name": "dev1", "target": "dev1" },
  { "name": "srv2", "target": "user@example.com", "passwordCommand": "security find-generic-password -s agent-usage-ssh-srv2 -w" }
]
```

- `target`: an alias from `~/.ssh/config` or `user@host`; authentication uses SSH keys by default, and account passwords are also supported via the `password` field (plaintext, mind file permissions) or the safer `passwordCommand` (fetches the password from the keychain or a password manager)
- Optional fields: `port`, `identityFile`, `nodePath` (remote node path), `cacheDir` (remote incremental cache directory), `timeoutMs`, `enabled`
- Remote requirements: no extra software to install; the plugin auto-detects a JS runtime (common locations under PATH / nvm / volta / fnm / asdf / homebrew, and tries to load `~/.nvm/nvm.sh`); fill `nodePath` only when detection fails. The SQLite source needs Node >= 22.5, otherwise it is skipped; the first fetch is full, later ones incremental
- Security: the plugin never reads or decrypts any remote credentials; remote logs are read-only and only a small incremental cache is written (`~/.cache/agent-usage-plugin`)
- Interface: the "Device" selector at the top switches between aggregate and single-machine views (sync status per machine appears below the selector); request log rows for a single agent carry a device source label

## Data and permissions

- Reads: local session logs on this machine (and on each remote host)
- Writes: the plugin data directory on the daemon host (scan state and host configuration); on remotes only the incremental cache
- Network: the plugin's own network access is only the update check (at most once an hour, reading only the public registry record and the pinned package.json from raw.githubusercontent.com and api.github.com, sending no data); SSH collection connects to your configured hosts through the system ssh command
- No login credentials are read, stored, or sent; no prompts, code, or log content is sent to any service
- Supports macOS and Linux; requires Paseo 0.13.0-beta.1 or later
