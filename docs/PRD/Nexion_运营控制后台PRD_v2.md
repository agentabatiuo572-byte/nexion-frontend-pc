# Nexion · 运营控制后台 PRD — V2 卷：设备与商城（域 E）+ 分销与团队（域 F）

> **卷定位**：本卷承接 V1 卷（`Nexion_运营控制后台PRD_v1.md`）的横切地基：§1.8 三原则（双账本 / server-canonical / 埋点优先）、A2 审计与双人审批、A4 埋点体系、B1 兑付覆盖率红线（默认 100%）、H1 运营阶段引擎（10-dial）与 D 域资金账本。全项目已取消 KYC、钱包配对、旧积分体系、旧实物发货队列及 V9–V12 活跃等级；平台代币统一为 **UVT**（协议字段中历史 `nex` 命名保持兼容）。

## 目录

| 章 | 标题 | 域 | 覆盖模块 |
|---|---|---|---|
| 10 | 设备与商城 | E | E1 商品目录与上架门 · E2 任务池 · E3 设备使用与升级置换 · E4 订单进度 · E5 设备管理 · E6 手机任务与校准 |
| 11 | 分销与团队 | F | F1 团队等级晋升 · F2 团队奖励设置 · F3 团队平衡奖励 · F4 奖励池、名额与排行榜 · F5 奖励记录核对 |

---

## 0. 卷内横切通用契约

### 0.1 数值精度与展示口径
- **精确十进制**：金额、收益、比例在 JSON 解析边界保留十进制原文本，不经浮点数舍入；`DECIMAL(18,6)` 字段最多 12 位整数、6 位小数，步长与最小正值为 `0.000001`。
- **展示去尾零**：列表、卡片、抽屉与确认框展示有效小数位，去除后端补零、整数不带小数点、不为同列对齐补零、不写 `$`（标明 `USD` / `USDT` / `UVT`）；悬停/聚焦可查后端原值。提交请求与审批对比始终使用完整原文本。
- **空值与失败**：缺失、null、读取失败显示「—」或读取失败提示，绝不伪造 0；`coverage.reliable !== true` 时覆盖率显示「—」，不按 0% 或低红线推断。代理读取失败归类为 `DEVICES_BACKEND_READ_UNAVAILABLE`（写失败保留结果未知提示）。

### 0.2 审批、理由与 B1 覆盖率边界
- **操作确认与理由**：所有高敏写操作均须填写操作理由（`reason`，按服务端 `reason-policy` 与去首尾空白 8–200 字取更严交集，服务端空值返回 `400 REASON_REQUIRED`），并落 A2 追加式审计（`actor / role / ip / action / target / before / after / reason / ts`）。
- **A2 双人审批**：审批提案创建后仅代表待审，批准前业务配置与状态不变；本域页面不提供批准入口，须由另一位具备审批批准权（`platform_a2_operation_approve`）及对应业务权限的有效管理员（资金类须超级管理员）在「操作记录与审批」批准后执行，禁止自批。
- **B1 覆盖率红线**：放大资金流出方向的操作在服务端执行（及规定的提案预检）时核验可靠 B1 覆盖率；覆盖率低于红线返回 `422 COVERAGE_BELOW_REDLINE`，快照不可靠返回 `503 COVERAGE_SNAPSHOT_UNAVAILABLE`，票据保持待审且对象锁不解除；等于红线放行。

### 0.3 原操作结果未知恢复（R1 通用规则）
- **发前持久化**：所有高敏直写与 A2 提案在发送前于当前标签页持久保存完整原请求（method/path/body）、原对象快照、原理由、操作者、原 `Idempotency-Key` 与 24 小时期限；持久保存失败则禁止发送。
- **未知冻结与重放**：遇网络错误、5xx、坏回包或未收敛幂等码（`401/403/408/425/429`、`IDEMPOTENCY_*`）时进入「结果未知」，冻结原输入并锁定同对象新修改，刷新后在页顶恢复列表呈现（按「N 项操作结果未知 / N 项在等审批 / N 项已有结论」分类计数，默认展示 3 条，可展开全部，新记录排前）。24 小时内仅允许按原请求、原命令号重试；超过 24 小时禁止重发，仅保留只读查询。
- **权威收敛与解除**：首次发送收到可读 4xx 确定业务拒绝时清除新记录并保留表单输入；原号重试仅在收到明确业务拒绝（`isExplicitRejection`）并经人工核实后可解除本地保护（拒绝标记随原记录持久化，刷新后仍可核对解除）。审批提案原号重试成功后，须再按原命令号 `GET` 查询当前审批单权威状态（不把历史建单回执当作当前待审）；仅对**从未取得票号/建单证据、已超过 24 小时、且按原号查询精确返回 `A2_PROPOSAL_NOT_FOUND`** 的提案，允许在确认框勾选核实并二次查无后解除。结案后须成功重读当前业务数据才开放新修改。
- **受控核查（E2/E4/E5/E6）**：直接写超期或结果仍未知时，具备调查权限及对应域读权的在职超级管理员可按服务端绑定的 `scope / commandKey / requestHash` 提交核查结论（`SUCCEEDED / NOT_EXECUTED / STILL_UNKNOWN`）与审计证据；最新状态仍为 `PROCESSING` 时不可结案，缺有效证据不解锁。

---

## 第 10 章 设备与商城（域 E）

> **域职责与跨域归属**：覆盖 E1 商品目录与上架门、E2 任务池、E3 设备使用与升级置换、E4 订单进度、E5 设备管理、E6 手机任务与校准。
> - **E1** 为商品规格唯一权威源（C1 用户画像 fleet 卡只读引用）；代际发布门由 **H1** Phase 月龄驱动（E1 调发布时点与抵扣额，不持 Phase 权威）。
> - **E3** 为产能曲线与换新阶梯唯一权威源（K2 只读消费已完成置换、正数佣金与 IN 向赠送事实）；残值额度仅置换结账扣减，不入余额、不可提现、不可累加。
> - **E4** 持订单状态机权威；支付走 D1/PSP，已支付落 D4 账本，退款在订单事务内原子更新钱包、累计充值、退款流水与账单。

### [E1] 商品目录、定价与代际发布门

#### 1. 核心数据契约与状态分离
- **交易真源**：`nx_product` 为商品编号、名称、档位、售价、双币日产、库存、销量、销售状态、代际与解锁阶段的唯一服务端真源（App `GET /api/store/catalog` 同源只读投影）；`nx_admin_device_sku` 仅存托管机房文案、功耗、AI 参数、资料名称与 HTTPS 链接、媒体引用与结构化 `purchaseGate`（历史核心字段不得反向覆盖 `nx_product`）。
- **三态分离**：销售状态 `saleStatus` 仅 `on | off | pending`；生命周期 `lifecycle` 仅 `active | legacy`；未发布阶段由 `unlockPhase` 与代际发布门（`nx_admin_device_generation_gate`）独立控制。`stock = 0` 仅表示售罄，不自动改写 `saleStatus`。
- **并发版本**：完整编辑、上下架与删除须携带最近一次读取的 `updatedAt` 作为 `X-Product-Revision`（`DATETIME(6)` 单调递增，同秒并发亦不可复用旧版本），冲突返回 `409`。

#### 2. 页面布局、独立读取与交互规则（`/devices/pricing`）
- **卡片墙与筛选**：首层展示「在售 / 草稿 / 已下架 / 上架受阻」四项可切换筛选统计、开放阶段线与搜索框（支持名称、商品编号、预设角标类型名及原文、GPU、托管机房）。结论区列出受阻、旧编号、待核实及在售未配置任务等级数量与入口。
- **卡片与抽屉**：商品卡展示名称与状态、编号与档位、USD 售价、托管机房单列、UVT 日值/试用/开放阶段另排；库存条分母为「已售 + 剩余」（不限库存不画条）；`stock < 50` 橙色 `NN LEFT` 告警。商品资料按 4 组默认收起。编辑抽屉分四区「基本信息 / 收益与任务 / 库存与购买条件 / 规格与资料」，编号与真实销量只读；未保存离开提供「继续 / 放弃 / 提交审批后继续」三选；确认框改动多于 4 项收起时，核心交易字段（售价、算力点、任务等级、月目标、波动、日收益、Share 年率、商城状态、库存、开放阶段、购买条件）改动仍常显在折叠上方。
- **独立读取与降级**：商品目录、开放阶段与上架条件、阶梯折扣、E3 抢先购设置各自独立读取，已读商品不因关联块失败而隐藏；各操作仅依赖实际数据源（新增/编辑/上架需目录+阶段，下架/删除只需目录，阶段增改/既有上架条件编辑/偏移/撤销强制/移除只需阶段，删阶段/新增上架条件/强制开放还需目录，阶梯折扣只需折扣源，E3 关联失败仅禁用抢先购调整）。
- **变更判定与「收益说明」**：打开抽屉无输入时保存置灰；仅改 `computePoints` 即可启用（编辑留空保留原值、不构成修改；新建留空按 `price × 10`）；同数值文本视为相等。「收益说明」为派生字段，不单独构成运营修改；当快照有月收益目标且其等于 `T / 30`（6 位小数）折算值时，改前改后均为折算值标为「收益说明（按月收益目标折算）」，单边折算标「（按月折算）」。Cloud Share 每次保存自动刷新「收益说明」。

#### 3. 核心业务规则
- **新增商品（B138 流程）**：同一份草稿保存 UUID `createRequestId`，送审以商品名称为 `obj`、以 `(E, device_sku_create, createRequestId)` 标识提案、不传 `skuId`。待审批显示「待生成」，驳回/撤回/过期显示「未生成」，批准后核对 `createRequestId`、审批单号与 `resultSkuId`，实号核对成功后才开放商品资料入口。发起人可在「查询我的新增申请」按原键跨浏览器查询；驳回/撤回/核实未执行后重提须换新 UUID，旧草稿退出可继续列表但原键仍可核对。A2 批准说明按冻结商城状态区分上架、下架（「批准后创建为下架」）与草稿（「批准后保存草稿」，草稿/下架放大月目标提示「上架后可能多付」）；冻结值为空时托管机房显示「按托管机房清单分配」，其余可空字段显示「—」。
- **商品系列管理**：页头「系列管理」支持新增、编辑、停用系列（A2 审批生效）。SKU 新增、编辑与上架须归属已启用系列（新建按档位筛选，编辑按原交付类型筛选）；有订单或已交付设备后锁定归属；停用系列保留原商品归属但禁止新选。月收益目标资格、任务路由与 E3 产能沿用系列规则。
- **月收益目标与任务池（DEVICE）**：
  - 仅支持 **Cloud Share、S1、Pro、Pro v2、Rack P1、Rack P2** 六类型号（手机及其他无产能规则型号不适用）。
  - 商品任务范围使用 `allowedPoolCodes` 多选四个固定 DEVICE 任务等级（L1 初级、L2 中级、L3 高级、L4 旗舰，无需 E2 读权即可选择；具备 `device_e2_read` 时附显任务数及引用），上架至少选 1 个；等级只决定可运行任务内容，不决定收益金额。App 公开 `taskLevels: number[]` 仅展示本地化等级文案。
  - 选有任务等级时**禁止清空月收益目标**（拒绝 `clearMonthlyTarget=true`）；草稿保存、发布、仅改目标与 A2 回放统一校验候选任务池须包含正额 USDT 且时长 ≤ 120 分钟的任务（异常码 `SKU_POOL_REQUIRED / SKU_POOL_TARGET_REQUIRED / SKU_POOL_KIND_INVALID / MONTHLY_TARGET_CLEAR_FORBIDDEN_WITH_POOLS / MONTHLY_TARGET_POOL_INELIGIBLE`）。合法候选池为空时设备进入 `WAITING_CONFIG`，不运行、不累计应得。
  - **预估公式**（月收益目标 $T$，允许波动 $b\%$，当期 E3 产能比例 $c$）：
    - 满产能预估日均：$\text{dailyEstimate} = T / 30$；在用设备预估日产 = $(T / 30) \times c$；持续运行月区间 = $T \times c \times (1 \pm b\%)$（停机不补发）。
    - Cloud Share 预估日区间 = $T(1 \mp b\%)/30$；参考年奖励率 = $T(1 \mp b\%) \times (365/30) \div \text{price} \times 100\%$。
    - 预估回本天数 = $\text{round}(\text{price} / \text{dailyEstimate})$；首年预估净收益 = $\text{dailyEstimate} \times 365 - \text{price}$（参考口径未换汇）。
  - 有月收益目标时隐藏手填日产 USDT 与 Share 年率，改由目标折算；UVT 日奖（`dailyEarnNex`）独立维护，不受月目标影响。批准后仅影响新建任务与新领试用，运行中任务及已有订单/已领试用保持原冻结记录；已有发布历史时仅改目标也会沿用已发布任务范围发布新策略（含已下架但有存量设备的型号）。
  - **旧型号维护例外**：原本在售的存量未知型号，在不重新上架、不改变月目标/波动及任务等级集合时，允许维护名称、图片等无关字段或执行下架。
- **托管机房**：SKU `datacenter` 为选填自由文本（≤ 128 字，不含汉字，可借 `/sku-datacenter-labels` 提示已有无汉字标签），仅作商品原填记录；新设备交付时从 E1 托管机房清单的启用中心按权重随机分配，实际机房记于单台设备（E4/E5 展示）。
- **营销角标、多语言标语与硬件文本校验**：
  - 角标预设下拉：无、推荐（`recommended`）、热销（`best seller`）、正热（`trending`）、升级首选（`upgrade pick`）、旗舰（`flagship`）、低门槛（`low barrier`）、自定义（≤ 64 Unicode 码点、不含汉字；读旧值按 NFKC/合并空白/小写归类，未改旧角标原样提交）。
  - 英文标语为基础回退值，中文与越南语标语选填（各 ≤ 255 码点，越南语不含汉字）；仅改角标或英文时不提交译文，保留其他语种已有译文。
  - 商品名称、自定义角标、英文标语、GPU 型号、功耗说明、在线率、资料名称及托管机房均禁止含汉字（Share 虽隐藏功耗输入，若已存功耗含汉字仍须拦截提示联系技术支持）。质保期限（月）仅填整数。
  - 功耗说明须标注 GPU 额定或整机实测口径，交付可识别格式：`1800`、`1,800 W`、`1,800 W TDP`、`1,800 W (per-GPU rated)`、`1,800 W (combined GPU rated)`（数值 > 0），否则交付失败。
- **展示销量与购买动态**：`displayBaseSales`（0–9,999,999 整数，默认 0）与「显示购买动态」开关（默认开）均走 A2 审批生效，仅影响 App/H5 展示，不写真实销量与库存。
- **购买门（`purchaseGate`）**：结构化配置 `rankMin`（0–12）、`activeDirectMin`、`teamVolumeMin`、`mode`（`all | either`）、`quotaCap / quotaSold / quotaPeriod`（仅支持 `lifetime`；旧 `month` 数据只读不可存）、`enforce`。Gen-2 默认：Pro v2 `V≥2`、Rack P2 `V≥4`。服务端在普通单、组合单、Trade-in 与容量替换提交前强制复验，配置畸形或用户事实缺失时失败关闭。
- **代际发布门（E1b）**：以 H1 Phase 月龄为驱动源，配置单位为绝对发布月 `releaseMonth`（12 月节奏表权威：**月 5 `stellarbox-pro-v2`、月 10 `stellarrack-p2`**；代际抵扣 `tradeinDiscount` 默认 Pro v2 `$300`、Rack P2 `$800`，与 E3 折抵叠加构成净付）。支持按阶段编号匹配当前节点、绝对偏移（`-12` 至 `+12`）与强制解锁（不改 `saleStatus`，不跳过 `purchaseGate`）。当前阶段待核实时，限制依赖当前阶段的上架、强制开放与阶段删除写入，但仍可手动选择与商品一致的启用阶段新增非强制上架条件。
- **套餐折扣 ladder**：多件结算阶梯折扣（默认 4 件 12% / 3 件 8% / 2 件 5%，各档 0–30% 且须保序 `4件 ≥ 3件 ≥ 2件`），走 A2 审批，仅对新购物车生效，调高提示支出放大但不检查 B1 覆盖率。

#### 4. 参数、权限与审批矩阵

| 参数 / 动作 | 范围 / 约束 | 通道与执行权 | B1 覆盖率与风控 |
|---|---|---|---|
| 新增 / 编辑商品（价格/算力点/月目标/等级/规格/库存） | `price > 0`；`computePoints ≥ 0` 整数；`monthlyTargetUsdt` 1–1,000,000（≤2 位小数）；`monthlyTargetBandPct` 1–50%（≤1 位小数）；`installMonths` 1–24；`stock` `0–2147483647` | A2 审批（商品运营 lead / 超管发起，另一位有商品修改权的超管批准） | 调价仅影响新单（在途锁价）；开启/提高 $T\times(1+b\%)$ 批准时查 B1（不通过返 `COVERAGE_BELOW_REDLINE` 保留待审）；单笔任务奖励超域返 `MONTHLY_TARGET_REWARD_OUT_OF_RANGE`（附 `maxRewardUsdt` 与 `affectedSkuIds`） |
| 上下架 / 删除商品 | `saleStatus`: `on/off`；删除保留影响勾选 | A2 审批（商品运营 lead / 超管） | `stock = 0` 仅售罄不下架；已有非份额商品开放阶段为空禁止保存 |
| 代际发布门 / 偏移 / 强制解锁 / `tradeinDiscount` | `releaseMonth` 1–12；偏移 `-12–12`；`tradeinDiscount ≥ 0` | A2 审批（商品运营 lead / 超管）；同商品编号为审批目标防双待批 | 强制解锁仅改 `releaseState`，不改 `saleStatus`、不绕过 `purchaseGate` |
| 调套餐折扣 ladder | 0–30%，4件 ≥ 3件 ≥ 2件 | A2 审批（商品运营 lead） | 调高显示支出放大提示，不查 B1 覆盖率 |
| 媒体上传 | 保存原号、multipart、文件名/MIME/大小与 SHA-256 | 直接上传（刷新须选同文件校验后重试，裁剪图不可用原图替代） | 移除不删对象存储 |

#### 5. 核心接口与埋点
- **接口**：`GET/POST/PUT/PATCH/DELETE /api/admin/devices/skus[/:skuKey]`、`GET /api/admin/devices/sku-datacenter-labels`、`GET/POST/PATCH/DELETE /api/admin/devices/e1/generation-gates[/{skuId}]`、`PUT /api/admin/config/cart/bundle-discount`；App 侧 `GET /api/store/catalog`、`GET /api/store/purchase-eligibility`。
- **埋点**：消费 `store.viewed`、`product.detail_viewed`、`checkout.completed`；产生 `admin.product_listed/unlisted`、`admin.product_price_changed`、`admin.generation_released`（`mode: schedule-advance | schedule-delay | force-unlock | discount-change`）。

---

### [E2] 任务池（DEVICE）

#### 1. 业务规则与固定等级
- **隔离定位**：维护非手机生产设备（`kind=DEVICE`）的四个固定任务等级 **L1 初级、L2 中级、L3 高级、L4 旗舰**（等级本身不可增删改名）。与 E6 手机任务池（`PHONE`）完全隔离。等级只决定运行任务内容，收益由 E1 已发布月收益目标配平。
- **四池联合候选检查**：四池同次读取后，联合非草稿 `productKey` 判断是否存在所有候选等级均无启用任务的商品，按真实无候选商品数 N 警示；四级全空时额外警示。商品引用完整名单按「已发布 / 草稿 / 已下架有设备」三组展示。
- **容量与字段约束**：
  - 每级最多 **200 个启用任务、300 个总任务**（含停用）。
  - 单条新增/修改：名称去首尾空白 1–128 字、不含汉字、同等级内不重名（含停用）；时长 **5–120 分钟且为 5 分钟倍数**；权重（`baseReward`）为正十进制 `DECIMAL(18,6)`（决定同级内相对分配权重，不代表单笔实际奖励）；资产固定 `USDT`。新增可选是否启用，修改沿用原启用状态。
  - 随机添加：每次 **1–50 条**，系统按英文目录生成名称，可选六类过滤：
    - `EM` 向量计算（30–60m）、`SP` 语音处理（45–90m）、`IG` 图像生成 / `LL` 大模型推理（60–120m）、`FT` 模型微调 / `VG` 视频生成（90–120m）。
  - 平均时长取全部启用任务算术平均；日单量由服务端返回 `1440 / avgDurationMinutes`，无启用任务显示「—」。

#### 2. 操作、影响校验、权限与接口
- **直写生效**：单条新增、单条修改（带 `expectedVersion`；版本冲突时加载最新任务，保留运营已修改项、其余取最新，清空理由后重新核对）、随机添加、批量启停均填理由后直接生效（免 A2 与 B1 覆盖率），后端按最终候选池做 D3 合规校验（含已下架但有存量设备的商品）。启用及添加仅影响新任务，运行中任务保持冻结版本。
- **批量停用与影响预览**：批量仅提交本页所选且与目标状态不同的行（实际 `updated` 可为 0）。停用前必须请求 `GET /task-pools/{code}/disable-impact?taskTypeIds=...`；若停用将导致某商品失去所有可用任务，弹窗列出商品名、受影响设备数（统计已激活且未停用、状态合格的非手机生产设备，含正在完成当前单的设备；为读取快照）及后果（「当前单完成后进入 `WAITING_CONFIG`，停跑期间不计收益、不补发」）；影响读取失败禁止提交。
- **查询与分页**：筛选立即查询，切级回第 1 页清选择并保留筛选/页长（默认 20，支持 10/20/50）；URL replace 记住 `pool / taskClass / enabled / pageNum / pageSize`。
- **权限与审计**：`device_e2_read` / `device_e2_write`。事件：`E2_TASK_POOL_RANDOM_ADDED`、`E2_TASK_POOL_STATUS_CHANGED`、`E2_TASK_POOL_TASK_CREATED`、`E2_TASK_POOL_TASK_UPDATED`。规则任务票及历史记录新增服务端不可变 `ruleTaskAction`（`CREATE / UPDATE / ENABLE / DISABLE`，`e2_task_update` 即使 `enabled=false` 仍为 `UPDATE`）。
- **接口**：`GET /api/admin/devices/task-pools?kind=DEVICE`、`GET/POST /task-pools/{code}/tasks`、`POST /task-pools/{code}/tasks/{taskTypeId}`、`POST /task-pools/{code}/random-tasks`、`GET /task-pools/{code}/disable-impact`、`POST /task-pools/{code}/tasks/status`。

---

### [E3] 设备使用、产能规则与升级置换

> **唯一执行规格**：产能曲线与换新阶梯以现行分段复利与 5 档残值阶梯为准；旧 `degradeEarly/Mid/Late`、`minEfficiency`、`minHoldingMonths`、旧 salvage 与九类通用 eligibility 编辑器均已退役或未实现，不得覆盖 E1 `purchaseGate`。

#### 1. 产能规则（E3a）
- **分段复利公式**：从 `100%` 起，逐月乘以所在月龄段的 $(1 + \text{delta}/100)$，结果取产能下限 `floor`（下限不重置后续内部连乘）；后端投影 6 位小数。
  - 前期：`1 .. stageEarlyEnd`；中期：`stageEarlyEnd+1 .. stageMidEnd`；后期：`stageMidEnd+1` 起持续（`cycleMonths` 仅决定图表范围，不截断产能）。
  - 8 类商品各自配置「参与产能曲线 / 固定 100%」开关（Cloud Share 默认固定 100%）。补贴窗口优先从 `purchasedAt`、否则 `activatedAt` 起算，仅影响展示不改 `applyCapacity`。
- **在用设备统计**：排除 `RECYCLED / DEACTIVATED / INACTIVE / RETIRED`；月龄按 `purchasedAt > activatedAt > createdAt` 至今整月数计算。三段台数由后端直接提供（前期 `earlyDeviceCount` 为月龄 `≤ stageEarlyEnd`，中期 `midDeviceCount` 为 `stageEarlyEnd < 月龄 ≤ stageMidEnd`，后期 `cliffDeviceCount` 为 `> stageMidEnd`）；无在用设备时 `averageAgeMonths = null` 显示「—」。

#### 2. 升级置换规则（E3b）
- **5 档折抵计算**：
  - 回本进度 = `旧设备累计已结算收益 ÷ 旧设备同型号当前售价 × 100%`。
  - 4 条分档界线严格递增；严格 `<` 界线落当前档，`=` 界线归下一档，第 5 档 `≥` 第 4 界线。
  - 5 档折抵比例在 `0–100%` 间严格递减（第 5 档可为 `0`）。
  - **折抵额** = `旧设备当前售价 × 档位比例 ÷ 100`（后端保留 6 位小数，以新设备当前售价封顶），仅抵扣应付金额，不入余额、不可提现、不可累加。
- **核心约束**：
  - `requireHigherPrice`：开启时新设备当前售价必须严格高于旧设备同型号当前售价；关闭时可换不同商品的同价或更便宜设备（应付可为 0）。旧机无有效目录价时均不可置换。
  - `maxDevicesPerOrder`：**仅支持 `1` 台**（新写入只接受 `1`，历史非 1 存值仅允许改为 1）。
  - 资格门槛：全部用户及 `L2+` 至 `L6+` 六选一（降低门槛为放大）；仍核验旧机归属/状态/付费资格及目标上架/库存/发布/购买门。
  - 生效范围：批准后对新报价与提交生效；用户已拿到的未提交报价在提交时按新规则重算，若应付或折抵变化则拒绝并要求重新报价；提交即完成，已完成置换不变。回收旧设备状态为 `RECYCLED`（页面无单设备恢复入口；后端 `POST /devices/{id}/restore` 仅对原始 `RECYCLED` 且非 `UNBOUND` 恢复至 `OFFLINE`）。
- **统计口径**：事务统计按最近 24 小时（恢复不计入成功率）；本月申请数与折抵合计按服务器业务日历，含未完成/被拒申请（非完成成交额）；「近 30 天高频置换账户」统计同期完成置换 ≥ 3 次且有正佣金或礼品入账的用户数（只读参考，不自动处置）。

#### 3. 14 个配置入口、审批与覆盖率
- **9 个单项**（`command={domain:E, op:e3_config, params:{key,value}}`，`obj=完整键`，`target=E/device_e3_config/<规范键>`）：前/中/后期每月变化、产能下限、补贴天数、升级置换开关、仅限更贵、最多抵扣台数、等级资格。
- **5 个组合**（`op=e3_config_batch, params.values=整组完整键值`，`obj` 排序逗号连接，整组原子不拆单）：分段月份、提示升级金额（`taskLock` 三项仅保存，当前 App 无消费者）、8 类商品参与开关、4 条分档线、5 档折抵比例。
- **审批与风控**：全部 14 个入口仅向 `POST /api/admin/platform/audit/operations` 发 A2 提案（`sourceDomain=E3, type=param, sos=false`；须 E3 写权 + A2 写/提案权，仅提案权无 A2 写权不可提交 5 组组合）。批准执行以当时配置形成候选（无 `expectedVersion/CAS`），放大方向须校验可靠 B1 覆盖率；涉及曲线/参与变化且受影响商品任务奖励上界超过 `999999999999.999999 USDT` 时拒绝。
- **接口**：`GET /api/admin/devices/e3/overview`、`GET /api/admin/devices/e3/tradein/overview`、`POST /api/admin/platform/audit/operations`。

---

### [E4] 订单进度

#### 1. 订单状态机与库存原子性
- **正常链路**：`placed → paid → provisioning → activated`（托管模式，无实物物流；正常付款后由服务端直接交付至 `activated`）。
- **失败/终态拆分**：`payment_failed`（支付失败终态，用户须重下新单；新单可选 `relatedOrderId` 须服务端校验同 `userId` 且原单为 `payment_failed`，服务端亦可按同用户+同 SKU+60 分钟内自动关联，用于 GMV 去重）、`expired`（未付超时，建议 15–30 分钟）、`cancelled`（取消）、`provisioning_failed`（配机失败，已付款可走退款）、`refunded`（已退款）、`chargeback`（PSP 拒付，标记后不可退款）。
- **复库原则**：`payment_failed / expired / cancelled / refunded` 须与订单状态更新同事务回退 `nx_product` 库存与销量（已软删商品亦承接复库，不恢复可见）。订单 ID 与 Bill ID 由服务端单源生成。

#### 2. 页面交互、筛选与四项写操作（`/devices/orders`）
- **汇总与查询**：等待核对计数仅含已支付、开通中、开通失败（已下单由系统处理不计）；汇总「进行中订单 / 失败订单」随搜索词变不随状态筛选变。状态分段（全部/进行中/已交付/失败/已结束）+ 搜索（订单号/用户编号/商品，300ms 防抖）+ URL 同步（`group/state/q/page/pageSize`，分页 10/20/50/100）。托管机房仅只读展示设备交付时的实际机房，无单订单改派入口。
- **详情抽屉**：包含步骤条、判断要点及 4 折叠区（订单信息/关联设备/状态轨迹/资金记录）；列表或详情加载中/失败时禁用全部写动作与已打开确认框；同订单较新详情状态优先于旧列表。
- **四项写操作（全部走 A2 审批）**：

| 动作 | 适用状态 | 权限与身份要求 | 业务规则与后果 |
|---|---|---|---|
| 推进订单（`e4_order_state`） | `paid → provisioning`、`provisioning → activated` | `device_e4_write` + A2 审批 | 仅确认已发生事实：`paid→provisioning` 须款项已结且设备/实例/机房事实齐全；`provisioning→activated` 须设备已激活；不可将 `placed` 手动改 `paid` |
| 取消订单（`e4_order_cancel`） | 仅 `placed` | `device_e4_write` + A2 审批 | 必选用户可见取消原因，不可撤销，同事务复库 |
| 标记失败结果（`e4_order_terminal`） | `placed` / `paid`（仅拒付）/ `provisioning`（仅开通失败） | `device_e4_write` + A2 审批 | 不退款；标记拒付后不可再退款；标记开通失败后已付款可走退款 |
| 退款（`e4_order_refund`） | `paid / provisioning / activated / inventory` 及已付款的 `provisioning_failed` | 发起：`device_e4_order_refund` + A2 提案/写权（后端验真实超管或有效 `FINANCE_LEAD` 授权，不按主角色一刀切）；批准：另一位具 `platform_a2_operation_approve` + `device_e4_order_refund` 的超管 | **无直接退款旁路**（直调返 `E4_REFUND_APPROVAL_REQUIRED`）。批准执行时重核当前及执行后 B1 覆盖率，低于红线或不可靠则拒绝（详情页覆盖率仅为全额预览，不拦合规少退申请） |

- **退款金额、单事务结算与任务影响**：
  - 输入 `refundAmountUsdt`（`0 < 金额 ≤ 订单本金`，有效小数去尾零后 ≤ 6 位，按原文本十进制保存提交）、退款渠道（当前唯一 `WALLET`）、用户可见退款原因（用户申请退款 / 重复支付 / 设备无法交付 / 订单异常 / 其他原因）及操作理由。
  - 批准后通过 `E4OrderRefundSettlementFacade` 单事务执行：退回 USDT 钱包、付款记录标为已退款、写退款流水与账单、按实退金额核减 `cumulativeDepositUsdt`（最低为 0，仅用于后续业务判断不撤销既有资格）、整单库存回退。
  - **普通购买设备任务影响（`refundImpact`，不含促销赠品与 `TRIAL_CONVERT`）**：仅处理仍属原购买者且未退款/回收的 `PURCHASE` 设备，标为已退款并停用，后端扣除已提交 allocation 防重复计入：

| 投影字段 | 业务语义与未知处理 |
|---|---|
| `completedPending`（完成待结算） | 按原规则结算一次；运行统计完整且非 null 才列项数、USDT、UVT |
| `unfinishedTaskCount`（未完成待停止） | 随退款停止；运行完整且非 null 才列值，否则显示「未知」 |
| `stoppedTaskCount`（已停止） | 持久事实，已知 0 仍写 0，不因运行态失败变未知 |
| `creditedRetained`（已到账保留） | 已到账设备收益不扣回；保留项数与两币已知事实 |
| `asOf` 范围与时间 | 截至 `asOf` 的快照；`runtimeComplete=false` 时待结算与未完成一律未知，不新增退款阻断 |

  - **促销赠品与试用转购**：已发放的 `PROMOTION_GIFT` 赠品设备收回停跑，已到账赠品收益不扣回由平台承担；促销奖励追回与平台承担损失以执行后奖励台账为准（读奖励需 `growth_promotion_reward_read`，无权或读失败不阻断退款）；`TRIAL_CONVERT` 试用转购奖励按当时规则最多追回未花部分，未追回转人工核查。

#### 3. 接口与埋点
- **接口**：`GET /api/admin/devices/orders?state=&keyword=&pageNum=&pageSize=`、`GET /api/admin/devices/orders/:orderNo`、`POST /api/admin/platform/audit/operations`。
- **埋点**：`order.*` 订单生命周期事件（`placed / paid / provisioning / activated / payment_failed / expired / refunded / chargeback / provisioning_failed`，`is_server_authoritative=true`；A4 扩展 `order` domain 前过渡使用 `checkout.order_*` 并携 `is_order_lifecycle: true` 与 `domain_override: 'order'`）；GMV 权威口径为 `order.paid`（`checkout.completed` 仅漏斗归因不计 GMV，`relatedOrderId` 重下单不重复计 GMV）；管理审计 `admin.order_refunded`。

---

### [E5] 设备管理

#### 1. 范围、状态机与归属门禁
- **范围**：仅购买（`ORDER`）、置换（`TRADE_IN`）、试用转正（`TRIAL`）、赠送（`PROMOTION_GIFT`）的非手机用户设备；不含手机（在 E6）、未转正试用与测试设备。每人激活上限 **`MAX_DEVICES = 6`（含手机）**。
- **11 态与概览统计**：待激活、等待初始化（自动开始）、旧任务未结清（`LEGACY_PENDING`）、运行中、等待配置（`WAITING_CONFIG`）、已暂停、停用中（仍占名额，当前单结算后自动停用，禁止再处置）、已停用、已解绑、出错重试中（`ERROR`，每 30 秒自动重试）、任务已关闭（整页只读）。状态分布由 `total / running / waitingActivation / stopped` 派生 `other`，概览另独立提供 `errorRetry / legacyPending / waitingConfig` 三项有效态计数（不与四数相加）。
- **任务错误提示**：设备列表的状态说明、设备详情的判断要点和技术信息共用中文错误原因。已知错误展示对应的中文说明，未知错误显示「系统暂时无法处理这项任务」。后台日志保留原始错误供排查，详情继续显示下次自动重试时间。
- **归属与可激活规则（核心门禁）**：
  - 服务端激活前强制校验 `ownershipStatus = OWNED`（非 `OWNED` 返 `409 DEVICE_OWNERSHIP_NOT_OWNED`）。
  - **普通激活**：仅允许 `OWNED` 且原始状态 `INVENTORY`。
  - **强制激活（A2 审批）**：允许 `OWNED` 且原始状态 `INVENTORY / DEACTIVATED / INACTIVE`，以及早期归属仍为 `OWNED` 但原始状态为 `UNBOUND` 的存量设备（列表/详情显示「已停用 / 可以重新激活」）。
  - **不可再激活**：运营解绑（状态与归属同写 `UNBOUND`，显示「已解绑 / 不能再激活」）、已回收（`RECYCLED`）、已退役（`RETIRED`）、订单退款（`REFUNDED`，显示「订单已退款，不能再激活」）、赠送撤销（`REVOKED`，显示「赠送已撤销，不能再激活」）均不可激活。退款、赠送撤销、置换回收、取消激活与解绑写下的停跑原因不重复列为暂停原因。
  - **App 合法再激活**：非手机 `OWNED` 的 `DEACTIVATED` 设备可由用户在 App 合法重新激活（仅清 `deactivate / USER_DEACTIVATED`，保留其余系统暂停）。

#### 2. 七种写操作、查询与核查

| 动作 | 通道与权限 | 业务规则与后果 |
|---|---|---|
| 普通激活 | 直接 POST（`device_e5_write`） | 仅 `OWNED + INVENTORY`，占 1 个名额（≤ 6 台） |
| 取消激活 | 直接 POST（`device_e5_write`） | 有运行中任务则等待当前单结算后停用，无任务立即停用；不接新单、停用后不占名额、不退款；未入账旧任务直接取消不结算 |
| 暂停该用户 / 恢复该用户 | 直接 POST（`device_e5_write`） | 作用于该用户全部设备（含手机），单次最多 **200 台**候选；恢复**仅清除运营手动暂停**，保留退款、账户停用、手机离线/低电量、换机、解绑/停用/回收等系统暂停；实际恢复数取 `changedCount`，无候选返 `404 PAUSED_USER_DEVICES_NOT_FOUND` |
| 强制激活 | A2 审批（专项业务权 + A2 发起权） | 受每人 6 台上限；审批执行时若归属已非 `OWNED` 返 `409`（需驳回） |
| 解绑 | A2 审批（专项业务权 + A2 发起权） | 仅无运行中任务可执行；归属改 `UNBOUND`、**不可撤销、不可恢复**、不退款、购入时间不变、解绑后无收益 |
| 旧任务无收益终结 | A2 审批（`device_e5_write` + `proposal_create`） | 仅 `LEGACY_PENDING` 且核实前置证据不变后提交；取消结果不明旧任务，不发 USDT/UVT；若设备已申请停用，批准时一并停用 |

- **筛选、跨页锁与核查**：`GET /api/admin/devices` 支持精确 `Long userId`（`≤ 0` 返 422，点用户名额标记可精确筛该用户），与 `keyword / simState / source / productCode` 取交集，URL 同步并保留分页（10/20/50）。E5 与 E6 共用单设备/整用户待确认锁（单设备未知阻断同用户批量，用户批量未知阻断其单设备），仅在原发起页恢复。「最近 24 小时操作」默认折叠、展开才 GET（最多 50 条）。受控核查成功证据匹配持久审计大写 canonical action（`ADMIN.DEVICE_ACTIVATED / ADMIN.DEVICE_DEACTIVATION_REQUESTED / ADMIN.DEVICE_DEACTIVATED / ADMIN.DEVICE_PAUSED / ADMIN.DEVICE_RESUMED`）。

---

### [E6] 手机任务、收益、用户手机与校准规则

> **功能集中与退场边界**：`/devices/compute-config` 按读权分四区：「手机任务」「档位与收益」「用户手机」「校准与风控」（URL 记忆 `tab=tasks|tiers|phones|calibration` 与校准 `section`）。E6b 平台特性开关（`computeShareEnabled` 等）当前后端返回空，无生产写入入口。`E.compute.continuityFullHours`（连续在线满额时长）已退役，仅兼容只读，不参与收益计算。

#### 1. 手机任务池（`PHONE`）与 5 档收益
- **手机任务池**：仅读/写 `poolCode = "PHONE"`（无随机添加，与 DEVICE 池互不相通），新增/编辑须填英文任务名（不含汉字），走 A2 双人审批与版本校验。参数编辑省略 `status`（启停走行内独立动作，不可借编辑改状态）。新建启用且 `baseReward > 0`、由停到启、提高奖励或启用态缩短时长，均由服务端判定为 `amplifies=true` 并触发 B1 覆盖率检查。
- **手机 5 档收益（T1–T5）**：USDT 与 UVT 日收益按正数 `DECIMAL(18,6)` 校验（最多 12 位整数 + 6 位小数，步长与最小值 `0.000001`），按十进制文本比较增减方向。调整走 A2 审批并按币种分权校验：改 USDT 须 `device_e2_phone_tier_usdt`，改 UVT 须 `device_e2_phone_tier_nex`（双币须双权）。批准后供后续校准与引导展示使用，不回溯已派 PHONE 任务快照。新用户引导收益对比为只读视图（手机取 T3、其他取在售商品）。

#### 2. 用户手机列表与处置
- 读取 `GET /api/admin/devices/phones?keyword=&pageNum=&pageSize=`，展示设备、用户、状态、每日收益、电量与心跳（含距上次心跳时间，遥测未采集字段显示「未采集」，不补 0）、操作。
- 复用 E5 归属门禁（`OWNED` 校验）、每人 6 台上限（含手机）、停用/解绑/强制激活/整用户暂停恢复动作与 E5 权限（E6 配置权不授予设备处置权）；App 再次激活不适用于手机。

#### 3. 硬件校准规则、换机策略、风控与生效路径
- **校准规则发布（A2 审批，`op=e6_phone_calibration`，发布版本称「第 N 版」）**：
  - `thresholds`：4 个严格递增正数，划分 5 档。
  - `androidSocRules` / `iosModelRules`：Android 按规范芯片（按档折叠展示）、iOS 按机型及已核实硬件别名匹配，配置运营算力值 `computeValue`（`0 < x ≤ 1,000,000`，最多 3 位小数，非物理 TOPS）；支持预设导入（预览新增/跳过/补充/冲突）。未知或精确型号不符的硬件进入待核验，不提供泛型号兜底。
  - 流程：编辑规则 → 试算预览（`POST /api/admin/config/phone-calibration/preview`，编辑后原试算失效）→ 提交 A2 审批（携 `expectedRevision`）。支持立即生效或预约未来至多 **366 天**（同时仅允许 1 个待生效版本；若批准时已过预约时间则批准即生效）。策略仅影响后续主动校准，不回溯已结算收益。
  - 校验范围：保留普通账号认证、安装标识、归属、绑定换机、服务端规则匹配、版本与幂等；不要求 APK 签名白名单或硬件密钥证明。
- **手机换机策略（A2 原子审批，须 `device_e6_write` + `flag_toggle`）**：4 项参数同单原子审批——`allowReplacement`（允许/禁止替换）、`minReplacementIntervalDays`（非负整数天）、`replacementWindowDays`（1–365 整数天）、`maxReplacementsInWindow`（1–100 整数次）。异机原生登录先停止旧手机任务，换机被拒亦不可继续领任务；原绑定合法恢复仅解除换机暂停并等待新心跳（保留运营暂停）。已购设备不受手机绑定策略影响。
- **机型风控设置（直接生效，不走审批）**：六模式与两阈值整组 `PUT` 保存，须携 `Idempotency-Key` 与理由，服务端按 key/hash 去重；支持按 `GET /api/admin/config/phone-calibration/risk/receipts/by-key?commandKey=...`（须 E6 读权且为原操作人或具核查权超管）读取原回执，及受控核查结案（成功证据白名单 `ADMIN.PHONE_RISK_SETTINGS_UPDATED`）。
- **收益估算三项兼容参数**：按精确 `paramKey` 单独 A2 审批发布至 `/api/config/platform`（基准算力降低为放大，基准日产与 UVT 折算系数增加为放大），仅承诺公共配置发布，不改变现行手机任务结算。
- **逐区授权**：手机任务与 5 档收益沿用 `device_e2_read/write`（及分币种专权），用户手机沿用 E5 权限，校准与风控用 `device_e6_read/write`；无对应读权不挂载区块、不请求数据。

---

## 第 11 章 分销与团队（域 F）

> **域定位与统一用词**：F 域覆盖 F1 团队等级晋升、F2 团队奖励设置、F3 团队平衡奖励、F4 奖励池/名额与排行榜、F5 奖励记录核对。前后台统一业务用词：好友购买奖励（`direct_purchase`）、好友设备收益奖励（`direct_device_earning`）、团队购买奖励（`network`，L1–L7 规则编号）、团队平衡奖励（`binary`，A 组/B 组）、同级奖励（`peer`）、好友升级奖励（`cultivation`）、团队激励池（`leadership`）、创世节点收益（`genesis`）。奖励账与钱包资金归 D4，不另立账本；仅统计真实已到账净额。

### [F1] 团队等级晋升

#### 1. 等级体系与五项晋升条件（`/network/v-rank`，V0–V8）
- **现行范围**：仅维护 **V0–V8** 九级（旧 V9–V12 退役，不可新写）；四页签分别为等级阶梯与详情、晋升记录、奖励发放记录（两套历史均每批 100 条按 ID 倒序追加）、App 等级说明。本月晋升按 `GROWTH_TEAM` 业务自然月计升档日志人次（含人工升级，同人多次升档分别计数）。
- **自动晋升与发放**：自动评估逐级晋升，晋升事件触发一级和二级上级评估（同一事件重放仅处理一次）。等级写入成功后记变更流水，升级发奖并触发上级评估；首次发放资金奖励须通过可靠 B1 覆盖率校验；晋级 UVT 进入本人冷却账，已达到过的等级及以下等级不补发。
- **五项晋升条件**：
  1. 自购算力点（保序）；2. 团队算力点（保序）；3. 达标人数（独立配置：统计一级和二级中至少有 1 笔有效已付款订单的成员，每人计一次，排除本人；已退款/拒付/已删除/未支付不计，含 Cloud Share 等全商品）；4. 下级领导者人数 + 5. 最低等级（按成员当前实际等级累计要求等级及以上人数；相邻两级均有有效条件时，先比最低等级、同级再比人数）。
- **配置边界**：等级行 `unilevelDepth` 仅配置展示，团队购买奖励结算以 F2 全局比例、暂停与 `depthGate` 为准；同级奖 App 暂未开放，比例仅配置。

#### 2. 17 个写入口与审批/生效规则

| 入口类别（数量） | 权限与通道 | 生效规则与关键约束 |
|---|---|---|
| 五项门槛逐项维护（5） | `network_f1_write`；放宽走 A2 `f1_rank_policy_change`，收紧/等值直存 | 分支数 0 改最低级、或正分支 `NONE` 降数量不算放宽（设有效最低级才放宽）。仅影响后续评估，无全量重算；直存不带版本，实际变更会使旧待批单版本失配 |
| 新增 / 编辑奖励（2） | 同上；增资/改资金/跨币按 B1 现价估值增加走 A2，其余直存 | USDT/UVT 精确正小数 `DECIMAL(18,6)`；券/SKU 选当前可发/可履约候选；仅改未来模板，历史快照不变 |
| 移除奖励（1） | `network_f1_write`；DELETE 直存 | 不回收已发奖励，不删历史 |
| 开启 / 关闭永久保护（2） | `network_f1_permanent_protection`；A2 `f_ui_config`（`F.vrank.permanent`） | `on` 保护后续评估不降级，`off`/缺值允许降到实际达到级；不扫描全体、不恢复历史最高级，人工降级不受保护限制 |
| 奖品名 / 各级头衔（2） | `network_f1_write`；A2 `f_ui_config` | 仅改显示值，不晋升、不发奖 |
| 人工调级（1） | `network_f1_promote_user`；A2 `f_vrank_override` | 有 C1 读权时按内部用户编号查当前等级唯一结果（无结果留未知不假定 V0）；批准重核真实等级与严格升/降方向；`promote` 仅发目标级奖励（中间级不补），`rollback` 不追回历史 |
| 奖励重发 / 冲正（2） | `network_f1_reward_reissue` / `reverse`；A2 `f_reward_payout_action` | **重发**仅限 `REVERSED`；**冲正**仅限 `GRANTED / REISSUED / PENDING_GRANT`（`FAILED` 无重发）。资金重发进冷却并核 B1；资金冲正按关联事件反向扣账（已到账余额不足失败，冷却中仅取消待入账）；SKU 恢复或取消履约。**券重发**：每次获批发新券（同次批准重试不重发），券失效/用户停用则失败。**券冲正**（仅处理最近一轮券）：必选「扣回 / 不扣回」（无默认）；未用券均作废；已用券选「扣回」按用券实际抵扣额（含比例券）扣 USDT 可用余额并记账，**余额不足允许扣成负数记为用户欠款**；缺抵扣记录仅改发放状态。同发放单待审时锁定重发与冲正 |
| 首次九级初始化（1） | `network_f1_write`；A2 `f_vrank_bootstrap` | 等级/奖励两表全空时一次建 V0–V8（`rewards=[]`），V1–V8 至少一项正门槛，不含资金奖励 |
| 保存 / 发布等级说明（1） | `network_f1_write`；PUT rank-policy 直接 CAS | 1–10 语言（含 `fil`），每语 1–100 段，理由 8–500 字，整包 ≤ 1 MiB；`DRAFT` 保留公开版，`PUBLISHED` 替换；未知时仅 GET 比对 `revision+1`，绝不重发 PUT |

- **审批人**：8 个始终审批、7 个按方向审批、2 个直接入口；专用放宽/增资审批须另一位具 A2 批准权的超级管理员，其余普通审批须另一位具 A2 批准权及对应业务权的管理员。

---

### [F2] 团队奖励设置

#### 1. 业务结构与计算公式（`/network/royalty`，`schemaVersion=2`）
- **层级关系（A→B→C）**：B 购买时 A 为 L1；C 购买时 A 为 L2、B 为 L1。团队购买奖励最多 7 层（L1–L7），不因资格不足压缩层级。页面按受益人等级展示 V0–V8 一级与二级比例区间及发放层合计。
- **结算代际独立**：`settlementMode`（`DIRECT_ONLY_V1 / SEVEN_V2`）、`sevenLayerEnabled`、`cutoverAt` 与购买拆分开关独立（切换至新七层结算后，关闭拆分仍按新七层结算）；历史奖励不重算。`policySchemaVersion=1` 的旧占位 50 不视为生效拆分比例。
- **好友购买奖励拆分（相对 L1）**：
  - L1 基础预算固定为 **10%**（唯一权威配置，不可另建第二总比例），L2–L7 沿原规则（USDT 比例按百分数输入带 `%`，如 `0.5% → 0.005`、`100% → 1`；UVT 系数不套百分数换算）。
  - 启用购买拆分后，先按原七层算出最终 L1 预算 $U_1$，拆分为：
    - $\text{USDT} = \text{floor}_6(U_1 \times \text{usdtSharePct})$
    - $\text{UVT} = \text{floor}_6(U_1 \times (1 - \text{usdtSharePct}) / \text{lockedPrice})$
  - 七层合并上限占用仍按拆前 $U_1$ 计（不释放额度给深层）；启用期间拆分 UVT 替代旧 L1 额外 UVT（旧系数只读），关闭则恢复未来 L1 全额 USDT + 旧系数 UVT。`usdtSharePct` 启用时须严格满足 `0 < x < 100%`。
- **好友设备收益奖励**：B 的真实已入账设备收益凭证（$\text{USDT} + \text{UVT} \times \text{nexUsdtPrice}$）乘以总比例（启用时 `> 0` 且 `≤ 100%`）再按双币正占比拆分给 A（平台额外支付，成员原收益不减）。影子收益、充值、礼金、邀请/团队奖励不计入，禁止递归。缺 UVT 行情时待计算，不默认价格或改发全 USDT。
- **独立设置**：
  - **冷却天数**：购买/其他奖励冷却只读引用 `commission/cooling-days`（0–90 整天，购买自首次整链 `preparedAt` 起算锁定）；设备分成冷却独立（0–365 整天）；与提现冷却（D5/H1）互不混用。
  - **Partner Status**：`Standard / Verified / Premium / Diamond` 四档非负非递减门槛，**当前仅保存配置，不自动判档或开通权益**。

#### 2. 审批、版本锁、接口与埋点
- **整组审批与双版本 CAS**：`PUT /api/admin/teams/direct-referral-policy`（A2 `f_direct_referral_policy`，`target=direct_referral_policy/current`）须同时携带 `expectedVersion` 与 `expectedSevenLayerRevision`，任何相关七层配置批准都会递增 `sevenLayerRevision` 并使旧直属政策预览/待批单失效。
- **方向与覆盖率**：L2–L7 费率与系数由服务端按当前值比较方向（调高 `amplifies=true, type=fund` 查 B1；调低/同值 `param`）；关闭购买拆分须按实际恢复的旧 L1 UVT 与增加的 USDT 核算 B1，缩短冷却同样复验 B1。
- **权限、接口与埋点**：读 `network_f2_read`；费率/UVT/倍率/政策 `network_f2_royalty_rate`；资格/Influence/暂停/上限/冷却/Partner `network_f2_policy_amplify`。接口：`GET /api/admin/teams/rates?schemaVersion=2`、`GET/PUT /api/admin/teams/direct-referral-policy?schemaVersion=2`、`GET /api/config/commission/direct-referral?schemaVersion=2`、`PATCH /api/admin/teams/commissions/config/:key`。埋点：`direct_purchase`（新七层 L1）、`network`（L2–L7）、`direct_device_earning`（直属设备分成）。

---

### [F3] 团队平衡奖励

#### 1. 结算逻辑与统计口径（`/network/binary`）
- **五步结算边界**：① 按有效实付订单与残额策略计算 A/B 两组体量 → ② 核验暂停状态、结算周期与门槛 → ③ 计算可匹配额并扣已消费量 → ④ 按匹配比例与剩余每期上限向下 6 位计算奖励 → ⑤ 创建结算 `PENDING`、奖励 `COOLING`（冷却取 `commission/cooling-days`，无有效值默认 30 天）与 USDT 账本 `PENDING`。
- **残额策略**：每月清零（本月订单扣月内消费）、每次对碰清零（成功游标后本月新订单）、转结（截止结算日全部有效订单双腿分别扣全部已消费 matched，含较晚结算日已消费记录）。
- **每期上限**：只读引用 H1 当月 `binaryDailyCap`（精确十进制），$\text{periodCap} = \text{dailyCap} \times (1 \text{ 或 } 7 \text{ 或当月天数}) - \text{该结算日已记金额}$。
- **读取与统计口径**：总览 `GET /api/admin/teams/binary` 最多返回 100 条历史结算（按结算日、ID 倒序，SQL 金额已取整不反算精度；本地支持按邀请人/状态/注册月筛选与 10/20/50 分页）。历史参与人数 = 所有结算记录 distinct owner；被拦下数 = `BLOCKED/REJECTED/FAILED/FROZEN` 行数；近 7 天自动分组不含人工分组；未匹配池 = 按当前残额策略双腿剩余中较大一侧合计（非两腿差额）。直接好友查询 `GET /api/admin/teams/binary/assignments` 按编号排序每页 20，分组时间优先按业务时区显示 `assignedAtIso`。

#### 2. 配置参数与 10 个操作入口

| 参数 / 动作 | 键 / 命令与目标 | 约束与生效规则 |
|---|---|---|
| 每组订单额门槛 | `F/f_ui_config` · `F.binary.threshold` | `(0, 5000]` USDT，最多 6 位小数；降低为资金放大（批准查 B1） |
| 匹配比例 | `F/f_ui_config` · `F.binary.matchRate` | `(0, 20]`%，最多 10 位小数（输入 `1` 提交 `1%`，比率 `0.01`）；提高为放大（批准查 B1） |
| 自动分组 | `F/f_ui_config` · `F.binary.spillover` | 开启仅在结算遇未分齐直接好友时按两组人数补齐（平数先 A），不按订单额、不批量预分 |
| 归零说明 | `F/f_ui_config` · `F.binary.gvResetCron` | 仅保存非空说明文本（非定时执行器）；结算日按 `GROWTH_TEAM` 业务日历 |
| 周期与残额（原子批量） | `F/f_config_batch`（`settlePeriod` + `residualPolicy`） | 每日/每周（周日）/每月（月末）；批准原子写入，任一失败回滚 |
| 暂停 / 恢复发放 | `F/f_ui_config` · `F.binary.paused`（`on/off`） | 暂停阻断后续新结算、不追回已记奖励；恢复不自动补结暂停期间日期 |
| 手动结算（A01） | A2 `F/f3_binary_settle`（`target=F/binary_settlement/<owner>:<date>`） | 需 `network_f3_write`，仅可结业务日历已结束日期；另一位超管批准时按当时事实核 B1；同 `owner+date` 已有回执则幂等返回原记录 |
| 直接好友归组（A09/A10） | 直接 `POST /api/admin/teams/binary/assignments` | 需读+写权，无 A2/无理由/无幂等键；仅直接好友可分 A/B 组，同组重放、**异组 409 不可换组**；未知时仅 GET 核对不重发 |

- **审批人**：手动结算须另一位超管批准；配置批准须另一位具 A2 批准权与对应业务权（`network_f3_match_rate` / `network_f3_engine_pause`）的管理员。批准后新配置立即用于下一次实际结算（含补结历史未结日期），已提交回执不变。

---

### [F4] 奖励池、名额与排行榜

> 路由 `/network/leadership-pool`，聚合团队激励池（F4a）、硬件配额（F4b）、区域大使审批（F4c）与排行榜反欺诈（F4d）四块独立契约。

#### 1. 团队激励池（F4a）
- **计算与结算**：本周未结算估值 = `本周已付款订单小计（排除退款/拒付）× ratio`，不超过本月剩余 `monthlyCap`；配置必须 `READY`（缺版本/比例/月上限/参与等级/合法 cron 不能结算）；按执行时参与等级与正票权分配（6 位小数舍去，最后一人接尾差），入账 `UNLOCKED` USDT。同周已有成功 `leadership` 事件则跳过，不补本周后续订单差额。自动调度每次仅结最近已结束的一周，不回补历史遗漏周。`voteWeights` 无正票数返回 `[]` 时其余区块仍可读。
- **每票值估算**：读取 `leadership-pool/vote-projection`，按 `每人票数 × 每票值` 原值相乘展示估算。
- **参数与动作（均走 A2 审批）**：
  - **提前结算本周池**（`F/f4_pool_settle`，`network_f4_pool_fund`）：发起与批准框按「读数等待/读失败 → 暂停 → 设置不完整 → 已派/已结算 → 覆盖率」五层顺序判断；批准真写前强制重查可靠 B1 覆盖率（低红线 `422`、不可靠 `503` 均拒绝并保留待审；自动周结算不查 B1）。
  - **奖池比例**（`F.pool.ratio`，0–30% 百分数，调高批准查 B1）、**每月上限**（`F.pool.monthlyCap`，非负支持 K/M）、**自动结算时间**（`F.pool.settleCron`，5/6 字段 Spring cron，按 `GROWTH_TEAM` 时区）、**参与等级**（`F.pool.unlockVRank`，V1–V8）、**各等级票数**（`F.pool.votes.{V1..V8}`，0–1,000,000 向下取整；0 票仍可列出修改、不分池）。

#### 2. 硬件配额（F4b）
- 读取商品月额度 `monthlyQuota`、本月 `ACTIVE` 占用 `current`（≥ 85% 且 cap > 0 标紧张）、剩余与资格条件（`directRefs`、`monthComputePointsText`、`ALL/EITHER`）；`quotaUsages` 返回本月 `ACTIVE` 最新 30 条（回收后即移出列表）。
- **调额度**（`F.quota.tier.{code}.monthlyQuota`，0–1,000,000 整数，带 `expectedMonthlyQuota` CAS，A2 审批）：新值低于本月已用或原值变化返 `409`，不改历史、不退单。
- **回收名额**（`F.quota.usage.{id}.status=recycled`，A2 审批）：将 `ACTIVE` 记录置 `RECYCLED` 仅释放名额，不退款、不删订单、不影响设备。

#### 3. 区域大使审批与材料核验（F4c）
- **申请与汇总**：单份申请限选 `venue / kol / print / dev` 四类之一，批准仅开通所选类别额度，不直接付款。总览返回最新 30 份申请（`PENDING` 优先）及全历史汇总（已批准总预算、所有申请总预算、`kol_budget_pct` 最大值、待审最早活动日期）。
- **两阶段材料核验（直接 `POST /ambassador-applications/{id}/materials/review`，不走 A2）**：分 `BUSINESS` 与 `FINANCE` 两阶段（无硬性先后顺序），各需对应专权、原材料版本、`PASSED / NEEDS_MORE` 与理由。场地业务通过须有效去重人数 ≥ 100（整数），不可带财务金额；财务通过必填非负认可额（12 位整数 + 6 位小数），不可带人数。支持 `GET /api/admin/commands/investigations/receipt-status`（只需 F4 读权）查原号回执；无确定回执时可按完整历史排除法收敛（原版本被替代或申请已处理，且完整历史无同版本/阶段/结论/理由候选记录）。
- **最终批准 / 驳回（A2 `F/f_ui_config`，`F.ambassador.{id}.status`）**：批准须带 `expectedMaterialRevision` 并经 `canProposeApproval` 校验；**批准执行人不可为发起人，且不可参与本版任一业务或财务核验**；执行时重核版本、必要材料/私有文件、两阶段通过、场地人数、认可额 ≥ 申请额、活动日期已到及可靠 B1 覆盖率。
- **申请规则配置**（`network_f4_pool_fund`，四类 ID 固定，默认预算 100–10,000）：未提高默认预算或任一最高预算时 `PUT /ambassador-policy` 直存（CAS `expectedRevision`）；**提高默认预算或任一最高预算走 A2 `f4_ambassador_policy_change`**（提案与批准均验 B1 与版本，须另一位超管批准）。

#### 4. 排行榜与反欺诈（F4d）
- **排名口径**：按 L1–L7 活跃同环境下级有效已付款订单的 `compute_points` 快照总和排序（不含本人，不从 USDT 换算），日/周/月/总榜候选上限分别为 20/50/100/100 人，周期按 `GROWTH_TEAM` 业务日历。页面展示前三名、上榜门槛与统计时段；暂停后快照不可用按「未存快照 / 旧按金额快照不可换算 / 读取失败」分原因提示。
- **配置与动作（均走 A2 审批）**：
  - **四榜奖池**（`F.pool.periodPrize` 整组 JSON 含 `today/week/month/allTime ≥ 0`）；**周榜覆盖额**（`F.leaderboard.poolUsd`，> 0 时优先于 `periodPrize.week`）。
  - **统一上榜门槛**（`F.leaderboard.minComputePoints`，0–9,007,199,254,740,991 整数点，默认 1；原 `minUsd` 已退役拒写 `F4_LEADERBOARD_MIN_USD_RETIRED_USE_COMPUTE_POINTS`）。
  - **第 1 / 前 5 最高占比**（`F.pool.top1MaxPct / top5MaxPct`，0–100%，未设置时默认 25% / 60%，按百分点原十进制比较方向；**仅限制榜单派奖，不限团队池**，前 5 按合计剩余额度封顶，超出不重分）。
  - **暂停 / 恢复**（`F.leaderboard.paused = on/off`）：暂停时事务捕获四周期不可变快照（重复暂停 409）；暂停期间自动派奖返回 0 仍推进 checkpoint，恢复不补发跳过周期；不影响团队池。
  - **取消本周资格**（`F.leaderboard.week.user.{id}.status=disqualified`）：依据预检（`disqualification-readiness`，覆及本周前 50 名）展示 K2 风险记录或 K1 关联簇编号；发起与执行均强制核验有效本周风险证据（无证据返 `NO_RISK_EVIDENCE`），仅管批准当周，移出周榜排名与派奖，不冻结/追回已有奖励。
  - **总榜派奖**（`F/f4_leaderboard_period_payout`，`period=allTime`）：暂停时不可新提；发起与批准框均展示派奖预览（实发合计、算出的合计、头部上限削减差额及逐人明细），批准真写前强制重查可靠 B1 覆盖率（低线 `422`、不可靠 `503` 保留待审）；按前 100 名 `N..1` 权重及头部封顶向下 6 位发 `UNLOCKED` USDT，已有成功 lifetime 事件则幂等不重复。

---

### [F5] 奖励记录核对

#### 1. 八类七态与读取口径（`/network/commissions`）
- **八类奖励**：`direct_purchase / direct_device_earning / network / binary / peer / cultivation / leadership / genesis`（USDT / UVT 分币种统计，不混加；双币组仅为正金额币种建事件）。
- **七态**：冷却中、已解锁（含即时奖种旧状态，不等同钱包可提余额）、已提现（`PAID/WITHDRAWN/SETTLED` 归一）、已冻结、已冲正、已拒绝、待追回。
- **读取与查询**：概览全局统计不随流水筛选变；点状态或类型清除其他筛选只查该项；手动查询支持组合类型、币种、用户编号、注册月份、状态，游标翻批每批 20 条；支持精确单笔查询 `GET /api/admin/commissions/{CM-id}`（不受时间窗限制，查无返 `404 COMMISSION_EVENT_NOT_FOUND`）。待价格组最多 100 组（无 `eventId` 不可处置）；异常样本从全局最近 200 条抽取（频次 ≥ 10，金额偏离与 `network` 层比例当前按奖种混币统计）；暂停名单全局最多 100 条；处置历史最近 50 条。
- **核心字段**：`commissionId / eventId / auditKey / version`（状态提案必带 `expectedVersion`）、`settlementNo / unlockAt`（真实组 `release_at` 毫秒）、`sourceRef / sourceDeviceId / policyVersion / basisUsdt / nexUsdtPrice`、`amountUSDT / amountNEX / recoveryPendingUSDT / recoveryPendingNEX`、`ledgerBizNo`（仅真实账本号跳转 D4）。

#### 2. 九个写/导出入口与规则

| 动作 | 通道与命令 | 核心业务规则与风控 |
|---|---|---|
| 冻结 / 解冻 | A2 `f_commission_status`（`freeze` 权，带 `expectedVersion`） | 暂停/冻结保留原冷却到期时间，解冻后按冻结时剩余时间继续冷却；历史已清空到期时间的旧记录解冻返 `409 F5_COOLDOWN_DEADLINE_UNRECOVERABLE` |
| 提前解锁 | A2 `f_commission_status`（`release` 权，带 `expectedVersion`） | 好友两类不开放；`network` 结算组须真正到达 `release_at`（批准时不查 B1）；无结算组在批准写前核验用户未暂停（`COMMISSION_USER_SUSPENDED`）及可靠 B1 覆盖率 |
| 冲正 | A2 `f5_commission_reverse`（`reverse` 权） | 无组旧冻结态须先解冻；须提供订单/等级发放号或有效客服工单号作为 `refundRef`。结算组按余额上限扣回、不足转待追回；无组余额不足整笔回滚不转待追回 |
| 批量补发 | A2 `f5_commission_reissue`（`reissue` 权） | 原子一票处理；仅可勾选已冲正、非好友、来源未退款行；生成新记录且来源仅消费一次（`network/binary` 按当前冷却，其余四类直接 `UNLOCKED`）；批准执行查可靠 B1，低线整批拒 |
| 用户奖种暂停 / 恢复 | A2 `f5_commission_suspension`（`suspend` 权） | 暂停冻结现存开放事件（直属奖励在 hold 下仍可生成 `FROZEN/WAITING_CALCULATION`）；恢复好友组无其他 hold 时回冷却（`release_at` 不重算），其他奖种恢复暂停表且冻结保留到期时间的旧行可解冻继续冷却 |
| 调整异常标准 | 直接 PUT `/commissions/anomaly-config` | `commissionAnomalySigma`（2–5，步长 0.5）、`layerRatioAnomalyPct`（10–50，步长 1）；仅影响后续样本挑选，不改奖励金额与状态 |
| 导出筛选结果 | POST `/commissions/export`（`export` 权） | 理由必填，不带 limit/cursor；最多 **50,000 行 / 10 MiB**，12 列（用户编号脱敏后 4 位），校验 SHA-256、BOM、表头与行数后即时下载，按原号去重 |

- **权限**：`read / export / write / freeze / release / reverse / reissue / suspend` 各自独立；审批由另一位具审批批准权与对应处置权的管理员执行。
