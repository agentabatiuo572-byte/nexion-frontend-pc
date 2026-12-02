# Nexion · 运营控制后台 PRD — V3 卷：金融产品（域 G）+ 增长活动（域 H3–H7）

> **卷定位**：本卷承接 V1/V2 卷的横切地基：§1.8 三原则（双账本 / server-canonical / 埋点优先）、A2 审计与双人审批、A4 埋点体系、B1 兑付覆盖率红线（默认 100%）、H1 Phase 10-dial 调度、D 域账本与 J1 应急熔断矩阵。全项目已取消 KYC、钱包配对、旧积分体系及持币活动（`holding`）；平台代币统一为 **UVT**（协议字段中历史 `nex` 命名保持兼容）；全卷采用中性运营用词（参考年奖励率、锁定金额、锁定奖励、提前解锁扣款、锁定计划、创世节点收益、每日收益比例、转让市场、转让手续费、释放、团队奖励）。

## 目录

| 章 | 标题 | 域 | 覆盖模块 |
|---|---|---|---|
| 12 | 金融产品 | G | G1 质押产品（只读历史）· G2 兑换风控与规则 · G3 UVT 价格管理 · G4 创世节点 · G7 锁定计划 |
| 13 | 增长活动 | H3–H7 | H3 用户任务管理 · H4 活动中心 CMS · H5 签到与 UVT 奖励 · H6 里程碑（已并入 H5）· H7 代金券 |

---

## 0. 卷内横切通用契约

### 0.1 资金安全、精度与服务端权威
- **B1 兑付覆盖率红线**：放大资金流出方向的操作（放宽兑换额度/降费、拉升 UVT 价格/恢复提价、提升创世节点价/排放率、提高锁定计划奖励率/降低扣款、提高任务/活动/转盘/签到/里程碑奖励等）须由服务端核验可靠 B1 覆盖率（红线默认 100%）。低于红线返回 `422 COVERAGE_BELOW_REDLINE`，快照不可靠返回 `503 COVERAGE_SNAPSHOT_UNAVAILABLE` 或 `B1_COVERAGE_UNRELIABLE`，票据保留待审且锁不解除；等于红线放行。**UVT 计价负债重估**：凡拉升 UVT 现价或曲线峰值，须以拟生效新价重算全量 UVT 应付负债后再判红线。
- **双账本与幂等**：所有 USDT/UVT 派发均落 D4 账本并计入 B2/D3 应付负债，G/H 域不另立账本。所有资金派发、claim 与 kill 操作均携 `Idempotency-Key` 去重；并发裁决遵循 **`kill/ended` 锁定优先于 in-flight claim**（终态后并发 claim 返 `409`）；参数变更不追溯既有在锁仓位/已结算记录。
- **精确十进制**：金额、价格、概率在 JSON 边界保留十进制原文本，展示去掉后端补零、整数不带小数点、不舍入、标明币种不写 `$`；`DECIMAL(18,6)` 最多 12 位整数 + 6 位小数；缺值或不可靠覆盖率显示「—」，绝不补 0。
- **服务端权威**：仓位状态机、UVT 价格与曲线推进、兑换门禁、创世节点归属、任务完成、连签、里程碑、幸运倍率与转盘 RNG 全部由服务端裁决，严禁客户端随机或本地放行。

### 0.2 审批、理由与原操作结果未知恢复（R1）
- **操作确认与审批**：所有写操作须填理由（8–200 字，服务端空值 `400 REASON_REQUIRED`）并落 A2 审计。走 A2 双人审批的放大类/关键配置提案，提交仅建待审单、批准前业务值不变，须由另一位具 `platform_a2_operation_approve`（资金/高敏类须真实超级管理员）及对应业务权限的管理员批准后执行，禁止自批。应急暂停（kill）由风控 lead / 超管止血执行，**恢复（pause → resume）归 A3/J1（仅超管 + B1 预检）**。
- **R1 结果未知恢复**：所有直写与审批提案发前须在当前标签页持久保存完整原请求（method/path/body）、原对象快照、原理由、操作者、原 `Idempotency-Key` 与 24 小时期限；存不下不发。未知结果冻结原输入并锁定对象，刷新后在概览加载或失败时仍可见可恢复；24 小时内仅允许按原体原号重试，超期仅只读查询。首次 4xx 确定拒绝清记录留输入；原号重试仅 `isExplicitRejection` 解除（`401/403/408/425/429`、`IDEMPOTENCY_*` 保留）。审批原号重试后须再 `GET` 查当前权威票据（不把历史 pending 回执当当前态）；直写无原号回执端点时读当前配置不能证明原命令结果。恢复结案后须成功重读当前业务数据才开放新修改（按读取世代接收，防止旧回包覆盖新态）。

---

## 第 12 章 金融产品（域 G）

### [G1] 质押产品配置（已退役 · 只读历史）

- **现行边界**：质押业务已彻底退役，仅保留历史只读查看（`GET /api/admin/market/staking`），所有角色（含超管）均无参数编辑、App 显示切换、开售/停售、单档暂停/恢复或罚没入口。
- **展示与查询**：
  - **原档位配置**：只读展示 30 / 90 / 180 / 365 天历史档位（期限、参考年奖励率、提前解锁扣款、最低锁仓额原值、锁定金额、原状态），缺档不补默认。
  - **概览与持仓状态**：直接采用服务端到期投影（持久 `ACTIVE` 且 `unlock_at ≤ now` 归入「到期未领」，未到期留在「计算奖励中」），共 7 态：待确认、计算奖励中、到期未领、提前解锁、已领取、已罚没、已退款；读取不推进库状态、不领取、不记账。详情字段包括订单编号、用户、档位、锁定金额、下单奖励率与扣款、开始与到期时间（北京时间）、预计奖励与备注。
  - **按编号查单笔**：历史列表默认展示各状态最近 50 笔；输入完整仓位编号（`STK-` 开头区分大小写）可调 `GET /api/admin/market/staking/positions/{positionNo}` 精确查询单笔详情，精确查无提示「没有这个仓位」，权限/网络失败提示「按编号没读到」并可重试。

---

### [G2] 兑换风控与规则

#### 1. 核心机制与状态机（`/finance-products/exchange`）
- **定位**：控制 UVT ↔ USDT 兑换的个人与平台日额度（按两方向 USDT 折合金额统计）、手续费、超额排队与紧急暂停。历史 KYC 阈值已退役。概览展示开关、排队（最新 50 单）、今日三类拦截统计（`user-cap / platform-cap / geo-blocked`）及今日 USDT 成交额；`gateType / gateReason / etaLabel` 允许 SQL NULL；排队单 `fromAmount / toAmount / amountUsdt` 保留 JSON 十进制原文并用 BigInt 汇总。
- **兑换单状态机**：`submitted → gated（拦截，含 user-cap / platform-cap / geo-blocked）| queued（排队）| swapped（成交·落 D4 bill）`；`queued → swapped（批次处理）| cancelled（取消）| failed（失败终止）`。
- **手续费分配**：单笔手续费 = `max(amount × EXCHANGE_FEE_PCT, EXCHANGE_FEE_MIN_USD)`（`EXCHANGE_FEE_PCT = 0` 时不计）。费率启用后，手续费按 **30% 进 G3 UVT 回购销毁池 + 70% 进 D1 `fee_buffer` 备付金**。
- **排队资金与批次处理**：
  - 有 HOLD 预占账本的排队单，下单时已扣减可用余额，成交不重复扣款，取消则退回原来源币种与金额并记账；无预占的历史单在成交时扣款，取消不扣不退。
  - 批次处理（`POST /api/admin/market/exchange/queue/process`，携 `Idempotency-Key`）由运营显式触发（无午夜自动任务），按最早可锁的 `ACTIVE` 非测试队列单、以执行时有效 UVT 价格/费率/额度逐单重算（额度不足跳过，轮到命中 `geo_block` 且过前置检查时取消；地域策略更新不扫描既有队列）。结果卡分别列成交/跳过/失败及 `orderStatus`（`FAILED` 订单已失败 / `QUEUED` 仍在队列 / `CANCELLED` 已取消）。支持按原号 `GET /api/admin/market/exchange/queue/process`（只需 `finprod_g2_read`）核对本人原批次回执；`404 G2_BATCH_RECEIPT_NOT_FOUND` 不证明未执行，保留原记录。
- **开关与 I5 风险披露分离**：`swap.blockedBy = I5_DISCLOSURE_GATE` 时紧急开关态为未知（`emergencyPaused = null`），不误判为已暂停或已开启；当 `emergencySwitch.exchange.unavailableReason` 为 `MISSING` 或 `INVALID` 时按关闭处理，禁用「处理排队」与「紧急暂停」。

#### 2. 参数、审批方向与权限矩阵

| 参数 / 动作 | 默认值与范围 | 通道与方向判定 | B1 覆盖率与风控 |
|---|---|---|---|
| `USER_DAILY_CAP_USD` | 默认 50，范围 `0–10,000` USD | 调高 → A2 `g2_exchange_param`；调低 → 直接 PUT | 调高在提案与批准各查 B1（Δ=0）；紧急暂停时禁用 |
| `PLATFORM_DAILY_CAP_USD` | 默认 20,000，范围 `0–10,000,000` USD | 调高 → A2 `g2_exchange_param`；调低 → 直接 PUT | 同上 |
| `EXCHANGE_FEE_PCT` / `EXCHANGE_FEE_MIN_USD` | 费率默认 0%（`0–10%`）；最低费默认 0.50（`0–5` USD） | 调低 → A2 `g2_exchange_param`；调高 → 直接 PUT | 调低在提案与批准各查 B1，确定新增应付 Δ 仅算当前有效非测试排队单新增净付额；暂停时仍可改 |
| `queueMode`（超额策略） | 默认 `QUEUE`（`QUEUE / REJECT`） | `REJECT → QUEUE` → A2；`QUEUE → REJECT` → 直接 PUT | 放宽查 B1（Δ=0）；关闭后在队单继续处理，仅新超额单拒绝 |
| 处理排队 / 取消单笔排队 | 运营 lead / 超管 | 直接 POST（带 `Idempotency-Key`） | 批次按执行时有效规则重算；取消按 HOLD 账本决定是否退还 |
| swap 全局紧急暂停 + `geo_block` | 风控 lead / 超管（止血） | 直接 POST `/api/admin/exchange/pause`（带 `Idempotency-Key`） | 停所有兑换并同步 J1；恢复经 A3/J1（仅超管 + B1）；新增 `geo_block` 国家排队单按锁定优先转 `cancelled` |

- **审批与权限**：放宽比较先按后端 6 位 `HALF_UP` 规范化后判定；直写若并发变向返 `G2_EXCHANGE_PARAM_APPROVAL_REQUIRED` 转提案。提案须参数业务权 + A2 提案/写权（`command={domain:G, op:g2_exchange_param, params:{paramKey,value,expectedValue}}`，`target=G/exchange_param/{paramKey}`），批准须另一位具 `platform_a2_operation_approve` 的超管；待审锁阻止同参数直接修改。角色分工：财务 lead/超管改额度与费率，运营 lead/超管管队列，风控 lead/超管管暂停，客服/审计只读。
- **接口与埋点**：`GET /api/admin/market/exchange`、`GET /api/config/exchange/caps`、`PUT /api/admin/exchange/{caps|fee}`、`POST /api/admin/exchange/pause`、`GET/POST /api/admin/market/exchange/queue/process`。埋点：消费 `exchange.swapped`，产生 `admin.exchange_caps_changed / fee_changed / queue_config_changed / paused`。

---

### [G3] UVT 价格管理

#### 1. 核心机制与部分可读口径（`/finance-products/market`）
- **定位**：维护 UVT/USDT 七天目标价曲线、自动推进排程、固定生效日、D7 后走法、应急现价与覆盖参数，展示 7 天计划图与 24 小时真实采样图（北京时间横轴）。
- **价格与覆盖率部分可读**：现价取 `nx_price_index` 最近 `ACTIVE` 正数记录；缺行/0/负值返回 `priceAvailable=false, currentPrice=null`（显示「—」，不算价差，禁用应急改现价，不补 0）。`coverage.reliable=false` 时写「读不准 · 不按低于红线算」，禁用「恢复自动变化」，其余参数照常可编辑（提价方向由后端复核）。
- **生效日口径**：「今天 Dn」优先级为固定生效日 > 已保存 `active_day_index` > UTC 星期几；价差 = `(现价 − 计划价) ÷ 计划价`；周峰值 = 七帧目标价最大值。

#### 2. 13 类写入口（W01–W13）与审批矩阵

| 入口 | 接口与参数范围 | 生效与审批规则 |
|---|---|---|
| W01 七天目标价 | `PUT /nex/curve`（`0 < price ≤ 1,000,000` USDT，≤ 8 位小数） | 改计划不立即改现价；**提高任一帧**走 A2 `g3_market_policy_change`（即使周峰不变，按改后周峰重估 UVT 负债核 B1）；降低直存 |
| W02 七天上涨概率 | 同 W01（`0–1`，步长 0.01，≤ 6 位） | **仅 dev 允许**（生产返 `422 G3_MANUAL_TUNING_FORBIDDEN_IN_PRODUCTION`，收到后禁用应急现价与上涨概率新写）；提高审批、降低直存；目前不影响公布价 |
| W03 七天波动幅度 | 已停用 | 实质修改返 `422 RETIRED_FEATURE`，页面只读；发布价直接取目标价 |
| W04 自动推进时间 | `PATCH /nex/curve/controls/schedule`（`HH:mm ZoneId` 或 cron，缺时区按 UTC） | **首次配置**走 A2 `initial-schedule`；同一 UTC 日最多推进 1 次，改排程不当场改价 |
| W05 固定生效日（Pin） | `PATCH /controls/pin`（`D1..D7` 或不固定） | **目标帧价 > 现价**走 A2（批准前不改价，批准时按当时目标价重算 B1 并发布）；`≤` 现价直接发布并停自动推进；取消固定仅清 pin |
| W06 D7 之后 | `PATCH /controls/loop`（循环 / 停在 D7） | 直接保存，不改现价；循环则 D7→D1，停末值则后续沿用 D7（不等于暂停） |
| W07 应急现价 | `PATCH /overrides/currentPrice` | **仅 dev 允许**；降低立即发布，**提高走 A2** 批准后发布；不改七天计划，新兑换执行时取新价 |
| W08–W11 覆盖参数 | `volatilityPct`（0–20%）、`oracle`（内部做市/外部喂价，须超管）、`deviationPct`（0–50%）、`costBasis`（App 当前无盈亏展示） | 直接保存（当前均无实时消费或外部拉价，不影响公布价与兑换） |
| W12 暂停自动变化 | `PATCH /overrides/paused`（`true`） | 直接保存，停自动推进与 5 分钟采样（按最后正式发布价结算）；有权人工改价/固定日仍可发布 |
| W13 恢复自动变化 | `PATCH /overrides/paused`（`false`，超管 + 暂停权） | 比较固定日或下一推进日目标价与现价：**提价走 A2**（提案与批准按当时目标价重算 B1）；其余查当前 B1 后直写；恢复后等下次推进变价 |

- **G3 专用审批与锁观察**：`command={domain:G, op:g3_market_policy_change, params:{values}}`，目标分别为 `G:nex_market_curve:weekly`、`G:nex_market_override:currentPrice`、`G:nex_market_control:schedule`、`G:nex_market_control:pin`、`G:nex_market_override:paused`，须另一位具 `platform_a2_operation_approve` 的真实超管批准，批准时复核 `expectedRevision` 与 B1 覆盖率。`OBJECT_ALREADY_PENDING / OBJECT_LOCKED_BY_A2` 拒绝形成锁观察：control 与非 `currentPrice` override 直写成功可清理该对象观察，weekly 与 `currentPrice` 直写成功保留「上次观察」。

---

### [G4] 创世节点（Genesis 经济）

#### 1. 核心公式、状态机与监控口径
- **已裁定每日排放率**：**0.1%/日**（权威默认值；偏离须附 `pmRulingRef`）。
- **每日应付计算公式**：每份有效持仓按 **`系列当前价（price_usdt）× 每日收益比例（%）× 0.01`**（6 位小数）再合计；参数生效后仅计算后续应付，已结算不回算。启用价格档位时，一级购买按价格档位报价，系列当前价只读展示并标注「分红按它算」；无档位时一级购买与每日分红均按系列当前价计算。
- **节点状态机**：`minted（一级铸造）→ held（持有计排放）`；旁路 `held → listed（二级挂单）→ sold（二级成交，扣 2.5% 转让手续费，排放权随 NFT 转移，新建批次发给新持有人）`。
- **排放派发与 ownership 监控**：当前无每日自动派发任务，需手动补发；「今日发放」仅统计当日成功发放明细，待发/失败不计入。`ownership` 视图只读展示 `tokenId / 持有者（脱敏）/ 来源（一级/二级）/ lifetime 排放估算`。所有正式聚合均联查 `nx_user.sandbox = 0`。写入成功后若随后概览刷新失败，保留成功事实与刷新前数据，禁用依赖概览的修改并提供「重试刷新」（仅重读，不重发原命令）。
- **市场开放与紧急暂停独立**：`marketOpenState`（`open / closed`，缺失按 `closed`；关闭提示四选一：`default / maintenance / phase_control / compliance`）与紧急暂停（`pause`，联动 J1）相互独立，各自阻断交易；从 `closed` 恢复开售时服务端强制核验可靠 B1 覆盖率（低红线或不可靠均拒绝）。

#### 2. 参数、审批与权限

| 参数 / 动作 | 默认值与范围 | 通道与方向判定 | B1 覆盖率与精确权限 |
|---|---|---|---|
| `TOTAL_SLOTS`（节点总量 `supply`） | 默认 1,000，须 `≥ 已铸造量` | 调高 → A2 `g4_genesis_param`；调低 → 直接写 | 调高提案/批准查 B1（Δ=0）；精确业务权发起，另一位超管批准 |
| `unitPriceUSDT` / `price`（系列当前价） | 默认 `$9,999`，`> 0` | 旧系列调高 → A2 `g4_genesis_param`；调低 → 直接写；有档位时不可改此项 | 调高按合格现有持仓逐笔「新日分红 − 旧日分红」之和为 Δ 查 B1 |
| 价格档位目录 | 连续区间报价，末端须与系列总量一致才可售 | 扩容或未售公共区间涨价 → A2 目录审批（锁 `G/genesis_catalog/tiers`）；其余直接保存 | 目录审批不查 B1，不自动开售 |
| `royalty`（转让手续费） | 默认 2.5%（`0–20%`） | 按有效整数基点调低 → A2 `g4_genesis_param`；调高/不变 → 直接写 | 调低查 B1（Δ=0）；`finprod_g4_royalty_write` |
| `divBase / emissionCurve / airdropPct / airdropLockDays` | 规范化后任何变化（含 `divBase` 空串首次配置） | 全部走 A2 `g4_genesis_param`（前 3 项须带 `decisionRef`） | 提案/批准查 B1（Δ=0）；各具对应写权（`finprod_g4_airdrop_pct_write / emission_curve_write / airdrop_lock_days_write` 等），另一位超管批准；旧值或系列变更返 `G4_GENESIS_PARAM_STALE` |
| `dailyDividendShare`（每日收益比例 `dividend`） | 默认 **0.1%/日**（`≥ 0`） | 首次配置或已有非零调高 → A2 `G4DividendApproval`（`GET /nex/genesis/dividend-approval-state`，带 `decisionRef + expectedRevision`）；调低/等值 → 直接写 | **待审锁例外**：调高待审期间仍可直接调低（更新 revision 使旧提高单批准失效）；升率查 B1，仅超管批准 |
| 手动补发今日收益 | 按 `batchNo` 快照核对 | 未完成且待付 > 0 → A2 `g4_genesis_rerun_dividend`（带 `decisionRef + expectedRevision`）；无待付走直接核对 | 紧急暂停会阻止补发；另一位超管批准 |
| 一二级市场紧急暂停 / `geo_block` | 风控/合规 lead / 超管 | 直接 POST（暂停须选排放处置：`held` 保留 / 暂停按 J1，带 `Idempotency-Key`） | 同步 J1；恢复经 A3/J1（仅超管 + B1） |
| 认购/预售/持有人/展示/模拟成交 | 预售起止与生效时间按 UTC 选到分（ISO `Z`） | 直接写（走 G4 R1 持久化与命令号去重） | 不并入通用提案 |

- **接口与埋点**：`GET /api/admin/market/nex/genesis`、`GET /api/genesis/state`、SSE `/api/genesis/marketplace/stats`、`GET /api/admin/genesis/ownership`、`GET /nex/genesis/dividend-approval-state`、`PUT /api/admin/genesis/{economics|dividend-rate}`、`POST /api/admin/genesis/pause`。埋点：消费 `genesis.purchased`，产生 `genesis.dividend_paid`、`admin.genesis_economics_changed / dividend_rate_changed / paused / geo_changed`（注：`commission.kind=genesis` 推荐佣金链路归 F5 域，前端 §10 原型暂不含此链路）。

---

### [G7] 锁定计划

#### 1. 核心机制与状态机
- **定位**：引导用户将余额锁定以获锁仓奖励、好友升级奖励倍率与创世抽奖券（后端复投落单事务原子执行 `debitBalance + stake`）。App 入口当前不开放，后台保留内部配置与监控（订单状态分布展示单数与本金 USDT；再次锁定率当前未计算）。
- **状态机**：`pending_lock → active → mature_unclaimed → claimed`；旁路 `early_withdrawn`（扣本金 N%，锁定奖励不发，本单未使用抽奖券作废）；历史分布兼容展示 `SLASHED / REFUNDED`。
- **奖励公式**：预计锁定奖励 = **`锁定金额 × 参考年奖励率百分点 × 锁仓天数 ÷ 36500`**（6 位小数 `HALF_UP`）。
- **两种倍率分治**：本页「好友升级奖励倍率（`nurture`）」当前仅写事件、系统暂不发奖，改后立即影响后续计算；H1 下发的「限时锁定计划倍率（`reinvestMultiplier`）」由本页只读展示，按用户参与时快照锁定。

#### 2. 六项参数、审批方向与权限

| 参数 | 默认值与范围 | 通道与生效 | B1 覆盖率与风控 |
|---|---|---|---|
| 参考年奖励率（`apy`） | 默认 35%，范围 **`0 < apy ≤ 300`** 百分点（0 与负数返 `422 G7_APY_OUT_OF_RANGE`） | 调高 → A2 `g7_repurchase_param`；调低 → 直接 PUT；仅新单生效 | 调高在提案与批准各查 B1（Δ=0）；财务 lead / 超管发起，另一位超管批准 |
| 好友升级奖励倍率（`nurture`） | 默认 ×1.5，`≥ 1.0` | 调高 → A2 `g7_repurchase_param`；调低 → 直接 PUT | 调高查 B1（Δ=0）；同上 |
| 提前解锁扣款（`penalty`） | 默认 15%，范围 `0–100%` | 调低 → A2 `g7_repurchase_param`；调高 → 直接 PUT；仅新单生效 | 调低查 B1（Δ=0）；运营 lead / 超管发起，另一位超管批准 |
| 锁仓期限（`lockDays`） | 默认 90 天，`≥ 1` 整数 | 直接 PUT；仅新单生效 | 不查 B1 |
| 创世节点抽奖券（`lottery`） | 默认 1 张/单，`0–100` 整数 | 直接 PUT，须带 `g4Ref`（去空白 ≥ 3 字） | 服务端校验「本月已发张数 + 目标张数 ≤ G4 奖池月容量」；拒绝保留表单与理由 |
| 快捷金额选项（`presets`） | 默认 `100 / 200 / 500 / 1,000` | 直接 PUT（后端两位 `HALF_UP` 去重升序） | 不查 B1 |

- **待审锁**：单参数待审时锁 `G/repurchase_param/<key>`（拦该参数全部直接修改，不影响其他参数）；页面加载即读 `pendingApproval / pendingOperationId` 标出锁状态与单号；旧值变化批准返 `G7_REPURCHASE_PARAM_STALE`。
- **接口与埋点**：`GET /api/config/repurchase`、`GET /api/admin/repurchase/orders`、`PUT /api/admin/repurchase/config`。埋点：`wallet.reinvest`（正式注册后经至少一个 cohort 周期双写灰度切换 B3 复投漏斗口径）、`staking.opened/claimed(product=repurchase)`、`admin.repurchase_config_changed / lottery_changed / params_changed`。

---

## 第 13 章 增长活动（域 H3–H7）

> **域定位**：H3–H7 构成平台留存与活跃增长引擎（服务 Day7 留存 > 60% 与注册→首购漏斗）。H1 Phase dial `questBonusMultiplier`（月 1–2 为 4×，其余 1×）由 H3 只读消费（另三项增长倍率 dial `newUserBonusMultiplier / inviteRewardMultiplier / reinvestMultiplier` 的最终落点在跨域收口确认）；H7 代金券属促销抵扣，不走 B1 覆盖率红线。

### [H3] 用户任务管理

#### 1. 四大页签、统计与业务规则（`/growth/quest`）
- **经营统计与监控**：展示领取率、本周完成与发放、本月有任务记录的用户（缺项写「—」不填 0）；24 小时完成数（`completed24h`）取真实 `completed_at` 滚动 24 小时闭窗实例数；异常比例按过去 24 小时创建实例的当前失败/异常/拒绝算到 1 位小数。
- **新手任务（`DAY_ONE`）**：
  - 用户注册时冻结任务清单、完成绑定、名称、类别、路由、译文、三档奖励政策、H1 任务加成及**完成期限**（`growth.quest.day_one.eligibility_hours`，**24–720 整数小时**；App 倒计时按此运行）。
  - 全额领取时限固定 **24 小时**；三档奖励格式为「全额 / 宽限 / 0 UVT」（`全额 > 0`，`0 ≤ 宽限 ≤ 全额`，有效小数 ≤ 6）；须完成整组任务才可领取，金额档位按**领取时刻**的注册年龄判定，到达完成期限终点即过期。
  - 原 `dayOne.windowMs`（任务时长说明）、`weekly.champBonus`（周冠军文字）与 `promoBanner`（首页备用卡 7 项，新写返 `422 RETIRED_FEATURE`）均已停用并从后台移除。
- **每周任务（`WEEKLY_T1 / WEEKLY_T2`）**：
  - 发布时冻结基础奖励（0–100,000 整数）、H1 任务加成、H3 阶段倍率及任务/绑定/译文；领取按冻结乘积向下 6 位取整，后续修改不回写已发布定义。
  - 阶段倍率（`P1–P6`）：范围 `0.1–5`（有效小数 ≤ 6），逐档 CAS（缺值用 `__MISSING__`）。
- **任务目录维护**：
  - 仅允许新建 `DAY_ONE / WEEKLY_T1 / WEEKLY_T2`；编号 2–64 位（英文/数字/`_`/`-`），建好初始为 `paused`；原名 ≤ 128 字，类别 5 闭集，路由 14 条白名单（历史退役路由仅准保留原值）；EN/ZH/VI 译文 ≤ 512 字（未填回退请求语言 → 英文 → 原名，已有基础三语不可清空）。
  - 启用须存在可信规范完成事件绑定、可用目标业务且英文及运营区语言名称齐备；归档为终态（不可改名/类别/路由/译文或恢复，但可继续维护周/月奖励）；仅已归档定义可软删除（不清除冻结副本、历史与审计）。
- **完成条件绑定**：维护 `producer / eventType / questCode / userIdField / enabled`（编辑/删除携原五字段 CAS）；同一 `(producer, eventType, userIdField)` 仅允许一条启用绑定；禁止移除活跃新手任务的最后一条有效绑定。
- **历史月度挑战**：仅保留历史查看、奖励维护（`0–100,000`，有效小数 ≤ 6，保留存量币种）、启停、归档与软删，不再新建或向 App 派发。
- **区号与周边界**：按用户注册 `countryCode` 精确匹配时区（未配置默认 `Asia/Ho_Chi_Minh`，与语言/IP 无关）；先复用未结束 assignment；首次启用或换区后继周从旧 `until` 接续至新时区下周一，之后走常规周一到周一。

#### 2. 审批路线、冲突重建与权限
- **八类放大动作走 A2 资金审批（提案与批准均核可靠 B1、正红线与 UVT 汇率）**：新手任务三档任一提高/首次配置、正奖励新建任务（`h3_mission_create`，`target=H/h3_mission/{missionCode}`）、周奖励增加、月奖励增加、周阶段倍率提高/缺值修复（配置类统一 `h3_quest_config`，`target=H/h3_quest_config/{configKey}`）。发起需 `growth_h3_write`，批准需另一位具 `platform_a2_operation_approve` 的超管。
- **地区周边界政策**：走 A2 `h3_weekly_region_policy`（`growth_h3_write` + A2 提案/写权；另一位具审批权、H 域访问权与 `growth_h3_write` 的管理员批准）。
- **收紧/同值与冲突重建**：其余直写保存；直写若因并发变化返 `H3_APPROVAL_REQUIRED`，原确认框切审批确认并锁定值与理由，由运营手动点「提交审批」建单。首次遇原值/版本冲突后保留输入和理由，重读后按本次稳定操作键重建同一确认框（若已达目标态则提示无需再提交）。

---

### [H4] 活动中心 CMS

#### 1. 六大页签、七类活动与既有活动规则
- **页面结构**：包含促销活动、奖励台账、政策、既有活动、玩法与抽奖、转盘奖池六大页签。
- **七类活动闭集（`EventKind`）**：`discount`（限时特惠）、`referral`（推荐有奖）、`wheel`（幸运转盘）、`regional`（区域 PK）、`boost`（加成活动）、`seasonal`（季节活动）、`onboarding`（新用户冲刺）。持币活动（`holding`）已移除。
- **状态机与主推**：活动状态 `upcoming → ongoing → ended`；用户参与态 `AVAILABLE → JOINED → CLAIMABLE → CLAIMED`（服务端裁决，ended 终态后并发 claim 返 `409`）。新建既有活动仅可选 **9 个内置编号**中尚未使用者（单次使用，删除后仍占用，通过 `GET /api/admin/growth/quest-events/events/create-candidates` 读取），初始状态固定 `upcoming`。主推位（`featured`）全站同时仅允许 1 个 `ongoing` 活动。下架/暂停仅停止新参与，既有已达标/进行中承诺继续履约。
- **玩法规则、创世抽奖与冲突合并**：首次开放后冻结经济规则；`DEVICE_RIGHTS` 政策 `taskEligibility` 固定为 `EXISTING_PRODUCT_RULES`。地区赛地区名称禁止含汉字。玩法/抽奖保存冲突时展示三方对比（打开时 / 别人改成 / 你填的）：无增删奖项时支持「合并后再核对」或「按我填的提交」；若任一方增删奖项则禁用合并，仅提供「按我填的提交」并逐项列出被覆盖差异。
- **多语言运营文案（App 上的文字）**：既有活动切 `ongoing` 或首次开启玩法前，须填齐运营区域必填语言（EN / ZH / VI）的 `name`、`description`（及仅转盘与无规则非现金旧活动的 `rewardName`），由概览 `copyReadiness` 标记就绪状态；草稿支持选填语种清空隐藏英文副本。
- **既有活动改奖励分流**：在固定支持名单且已有玩法规则的活动（`copyOnly`）修改奖励时仅改展示文字，直接生效不查 B1；无规则旧活动先调只读预览，开放期换资产或提高数量走 A2 `h4_legacy_event_reward_update`。
- **媒体与证据上传恢复**：上传宣传图或奖励证据前将元数据与 `File` 存 IndexedDB，未知恢复成功后若原草稿/义务状态与版本仍允许则自动填回原字段（不自动保存）。
- **时区口径**：促销合同与接口用 ISO/Instant（按 `Asia/Shanghai` 回读）；玩法/抽奖按 UTC 解析存储；筛选默认 `Asia/Tokyo` 转 UTC，卡片默认 `displayTimezone` 可切北京时间；候选审核与发布记录按北京时间显示。

#### 2. Lucky Spin 转盘奖池与三护栏
- **统一奖池**：日重置转盘（`evt-spring-spin`，UTC 00:00 重置，每日 1 次免费）与 H5 30 天连签发放的 bonus spin 票共用同一 `POST /api/events/:id/spin` 与同一奖池表（按 `eventId × userId × spinDate` UTC 日桶计票，超额返 `409`）。**Genesis 整台节点禁止进入转盘**。
- **档位与合法性校验**：
  - 档位数 **2–12 档**，各档概率（普通十进制，拒绝科学计数法）之和必须严格等于 **100%**，且至少保留 1 档不发真钱的 UVT 安慰奖；奖品名称须为英文（不含汉字）。
  - 仅可新增/编辑 `uvt / usdt / coupon` 三类（`coupon` 须填代金券 ID；旧 `points` 档仅允许通过专用受控接口退役，旧 `nex` 档禁止普通编辑）。
  - 真实 USDT 期望值：$\text{EV} = \sum (\text{realTier.amount} \times \text{weight} \div 100)$。初始参考配置（EV ≈ `$0.73/spin`）：安慰奖 +5 UVT（38%）、小 UVT +30（18%）、中 UVT +150（11%）、小额 USDT $1（5%）、$50 购机抵扣券（3%）、中额 USDT $20（0.9%）、大奖 USDT $500（0.1%）；历史积分档已退役。
- **今日用量与三项风险护栏 + B1 自动降级**：独立读取 `GET /api/admin/growth/quest-events/wheel-daily-usage`（UTC 自然日，实付金额仅计 `real_outflow=1` 行，代金券不计实付现金出账）：

| 护栏 | 默认值 | 生效规则 |
|---|---|---|
| `wheelDailyPayoutBudgetUSD`（日派彩预算） | `$2,000` | 当日（UTC）真实 USDT 派彩达上限 → 真钱档当日关闭，自动改发 UVT 安慰奖，次日 UTC 重置 |
| `wheelPrizeDailyCap`（单奖日库存） | `$500` 5次 / `$20` 50次 / `$50` 券 200张 | 单档达日上限 → 该档关闭，概率并入安慰档（0 或空为不限量） |
| `wheelRealPrizeEnabled`（真实奖总开关） | 开 | 关闭即停发全部真钱档，仅发 UVT/券（联动 J1） |
| **B1 自动降级** | `coverageRedLine`（默认 100%） | 每次 spin 服务端先核 B1；低于红线自动降级为仅 UVT/券档，覆盖率回升自动恢复 |

#### 3. 审批、待审锁、权限与埋点
- **A2 审批范围**：首次启用玩法（`h4_event_rule_enable`）、创世抽奖开放（`h4_genesis_raffle_open`）、无规则正奖励旧活动开放（`h4_legacy_event_open`）、无规则旧活动奖励放大（`h4_legacy_event_reward_update`）、转盘奖池放大/增删改（锁整池 `H/h4_wheel_pool/ACTIVE_POOL`）、护栏放宽（`h4_wheel_guard_update`）及首次正预算/开启护栏（`h4_wheel_guard_create`）。均由另一位具 `platform_a2_operation_approve` 的超管批准，放大类核 B1。
- **待审锁**：同一活动的玩法规则与既有活动设置互锁；创世抽奖按期锁；真钱开关与日预算各自独立锁；转盘奖项与概率整池锁；锁定期间调低或关闭亦被拦。
- **权限与接口**：上下架/主推由增长 lead / 超管（内容角色仅草稿）；奖励/转盘由财务 lead / 超管；`region / geo_block` 由风控/合规 lead / 超管；写权回收但保留 `growth_h4_read` 仍可按原号查本人申请（促销回执凭 `growth_promotion_read`）。接口：`GET/POST/PUT /api/admin/events`、`GET /api/admin/growth/quest-events/wheel-daily-usage`、`PUT /api/admin/events/:id/wheel`、`POST /api/events/:id/spin`。埋点：`event.joined / progressed / claimed`、`admin.event_published / featured_changed / reward_changed / wheel_changed / geo_changed`。

---

### [H5] 签到与 UVT 奖励（含 H6 里程碑）

> **合并说明**：原 **H6 累计收益里程碑** 已完整并入本页（`/growth/daily`），旧路由 `/growth/milestones` 重定向至此。

#### 1. 核心公式与统计口径
- **每日签到结算公式**：
  $$\text{实得 UVT} = \lfloor (\lfloor \text{每日基础奖励} \times \text{幸运倍率} \rfloor + \text{每满7天加奖}) \times \text{已激活签到倍率} \rfloor$$
- **幸运倍率**：`1.5×` 与 `2×` 两档概率由服务端单次互斥随机抽取（两项均 `0–100%` 且合计 `≤ 100%`，最高 `2×` 只读），客户端严禁随机。`p15 / p2` 配置统计标注 `fallback=ZERO_FALLBACK` 时，仅同读规则行可解析且确为 0 才显示 0%，否则留空防读失败误判。
- **统计口径**：`GET /api/admin/growth/check-in` 一次读取全部配置与统计；`todaySign` 按 `GROWTH_TEAM` 业务日去重；`signRate` 分母为有未删除 `nx_user_streak` 记录的用户（非注册总数）；今日 1.5× 实际比例含 2× 命中；近 7 天收益里程碑（`weekMsTrigger / weekMsNex`）与补救记录（`weekRevive`，不去重）均为滚动 7 天；连签分布为当前快照（升序最多 30 组）。停用成长权益只读，`businessAvailable: null` 不当作 false。
- **已退役只读项**：`interval`（签到检查间隔）、`broken / brokenHours`（断签小时）、`saver / reviveCards`（补签卡配置）均已退役（`configurable=false`，新写返 `RETIRED_FEATURE`），仅在「目前不生效」页签只读展示历史值；断签补救卡每次消耗固定 1 张。

#### 2. 配置项、请求契约与审批权限

| 配置项 | 输入约束与接口/CAS | 通道与审批规则 | 生效与风控 |
|---|---|---|---|
| 每日基础奖励 / 每满 7 天加奖 | `1–100,000` 正整数 UVT；A2 `h5_checkin_rule`（`params:{ruleKey,value,expectedValue}`） | **全部修改**走 A2（`growth_h5_rule_write` + A2 提案权；另一位具审批权与签到规则写权的管理员批准） | 批准后影响后续签到，不改历史 |
| 1.5× / 2× 幸运概率 | 单项 `0–100%`，合计 `≤ 100%`（普通十进制）；同上 `h5_checkin_rule` | 同上 | 仅提高概率为放大，**批准执行时查 B1**（提案不查） |
| 连签奖励 | 单一 `UVT / USDT / SPIN / BADGE`；资金 `> 0` 且 `DECIMAL(18,6)`；`SPIN` 为 `1–2,147,483,647` 整数；禁 `NEX/POINTS/积分`；`PATCH /check-in/streak-milestones/{id}` | 同币种数量上升或跨币新增正分量（由直写返 `H5_APPROVAL_REQUIRED` 分流）→ A2 `h5_streak_milestone`（全字段 CAS，提案与批准查 B1）；收紧/同值/合规徽章直存 | 零值直接 `422 STREAK_REWARD_AMOUNT_INVALID` 拒绝；未领者按新目录，已领不补退 |
| 成长权益（Power-Ups） | 解锁天数 `1–365` 整数；`CHECKIN_MULTIPLIER` 必填正倍率（8 位整数 + 4 位小数）；`ROUTE_BADGE` 不展示不改 `note`；`PATCH /check-in/power-ups/{id}/config` | 提前解锁或升倍率 → A2 `h5_power_up_config`（原天数与原值成对 CAS，提案与批准查 B1）；推后/降倍率直存 | 已激活权益不收回；新倍率作用于已激活者后续签到，断签失效 |
| 累计收益里程碑（原 H6） | 门槛 `1–100,000,000` USDT；奖励 `0–100,000,000` UVT（≤ 6 位小数），全档严格递增；`PATCH /earn-milestones/{key}` | 降门槛或升奖励 → A2 `h5_earn_milestone`（提案与批准查 B1）；反方向直存 | 用户在 App 成就页主动领取，一次最多一档；零奖励记 `FIRED` 不发 UVT，后续升奖不追发 |
| 收益里程碑检查间隔 | `1–60` 秒（先 6 位 `HALF_UP` 再向下取整）；`PATCH /earn-milestones/tick-interval` | 仅具 `growth_h5_tick_write` 的超管直接 PATCH | 当前仅保存配置，无后台定时发奖调度 |

- **审批人与冲突规则**：`h5_streak_milestone / h5_power_up_config / h5_earn_milestone` 三项专用审批由 `growth_h5_write` 发起，须另一位具 `platform_a2_operation_approve` 的超管批准（提案与批准均查可靠 B1）。首次保存遇 `H5_CONFIG_STALE` 保留输入与理由，重读最新值重建确认并重算方向；三项对象待审期间，其他渠道的合法直接收紧仍可生效并使旧提案批准时 CAS 失效。过期提案仅支持查询，不支持无单解除。

---

### [H6] 里程碑庆祝

- 已完整并入 **[H5] 签到与 UVT 奖励**，旧路由 `/growth/milestones` 重定向至 `/growth/daily`。累计收益里程碑的读写、审批、精确十进制、零奖励及 R1 恢复均以 H5 为唯一权威规格。

---

### [H7] 代金券

#### 1. 业务定位、21 项配置与统计口径
- **定位**：配置用户购机抵扣的 USDT 代金券模板（仅抵扣商品付款，不入可提现余额，**不走 B1 覆盖率红线**）。
- **核心参数（21 项）**：
  - 类型与面额：满减固定面额 **`1–1,000,000` USDT**；百分比折扣 **`1–99` 整数**（`8` 表示减免订单金额 8%，非八折）。两种券均校验使用门槛（0 不限）与封顶金额（0 不限）。
  - 适用范围：指定商品（空数组 = 全部商品；候选取后端目录首 100 项在售项）、目标人群、领取入口（空数组 = 不限入口；当前首页/商城提供手动领券入口）。
  - 弹窗与节奏：两项弹窗开关（App 当前自动弹窗关闭，配置继续保存）、弹窗延迟 `0–60,000` 毫秒、间隔 `0–720` 小时、单次 `1–10` 次。
  - 叠加与发行：叠加策略（`stackWithOthers` 参与与促销叠加校验，不表示一单多券；`splittable` 仅保存，当前整张核销无分次余额；试用转购暂未接入代金券）、发行上限 `0–10,000,000`（0 不限；正上限计入已用与作废，不恢复额度）。
- **北京时间整日有效期**：新增或修改日期时，开始取所选日 `00:00:00.000+08:00`，结束取 `23:59:59.999+08:00`；未改日期字段则原样保留服务端 `startAt / endAt` 毫秒值（历史非整日边界旧券在详情标注实际时刻）；0 表示立即开始 / 长期有效。
- **统计口径**：投放中统计看 `active` 状态（含已过期仍 active）；参与弹窗统计 `active` 且两开关开；发出/可用/使用/作废仅计未删模板的领取记录（grant，删模板后页合计会下降）。

#### 2. 六个写操作、权限与真实锁

| 动作 | 接口与通道 | 生效规则与限制 |
|---|---|---|
| 新增模板 | 直接 `POST /api/admin/growth/vouchers` | 保存模板，不自动发券，无 B1 预检 |
| 编辑模板 | 直接 `PATCH /api/admin/growth/vouchers/{id}`（`expectedVersion` CAS） | **已发过任一未删除领取记录（grant）后禁止更改券类型**；其余改动影响已领未用券的后续资格与抵扣；首次冲突保留表单与理由并重读重建基线 |
| 暂停投放 | 直接 `PATCH /vouchers/{id}/status`（`paused`） | 停新领取，不收回已领券；有效期内按当前模板仍可用 |
| 开启投放 | 同上（`active`） | **已过期券禁止投放**（返 `409 H7_VOUCHER_EXPIRED`，须先编辑有效期） |
| 删除模板 | A2 `h7_voucher_delete`（`voucherId + expectedVersion`，`type=param, amplifies=false`） | 另一位具审批权与 `growth_h7_write` 的管理员批准后软删模板；已有 grant 保留，已用订单不回算 |
| 作废未使用 | A2 `h7_voucher_revoke_available`（同上） | 批准时将届时所有 `AVAILABLE` 未删 grant 置 `REVOKED`（含已过期未用），`USED` 不变；不暂停或删除模板，后续仍可发券 |

- **权限与待审锁**：读 `growth_h7_read`，六项写 `growth_h7_write`（提案不另要求 A2 建单权）。列表 `pendingApproval` 为服务端真实锁投影，非空（含他人发起或字段全 null 的未知锁）即禁用编辑、启停、删除与作废，仅成功 `GET` 可收敛锁状态。过期提案仅支持查询，不支持无单解除；重试被明确拒绝可核实后解除本地记录。
