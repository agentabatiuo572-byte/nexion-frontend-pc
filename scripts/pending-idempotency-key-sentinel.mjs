#!/usr/bin/env node
/**
 * 内存态幂等键哨兵。
 *
 * 防的坑(2026-08-04 存量 2×P1):高敏动作的 Idempotency-Key 只存在内存
 * (模块级 `new Map()` / `useState<{fingerprint}>` / `useRef(new Map())`),刷新页面即清零;
 * 运营重试时铸出新命令号,后端无法去重 → **重复入账 / 重复操作**。
 * 正确范式 = `lib/admin/pending-mutation-store.ts`(sessionStorage + 24h TTL + fingerprint 校验)。
 *
 * 判据(两个方向都焊,缺一即「删除方向盲区」):
 *   1. 扫 app/ lib/ 里所有「可变 Map 型命令状态容器」,**未登记在下方台账的一律红**。
 *   2. 台账里登记了、但扫描扫不到的条目也红(防止条目被删/改名后台账静默失真)。
 *   3. MIGRATED 文件必须仍然**真 import 并调用**共享 store,且不得回退成裸内存态。**含调用点**:
 *      「文件里有 create 调用」不等于「命令号真的从 store 走」——最可能的回退形态是
 *      保留 `const x = createSlotAttemptStore(...)` 悬空(没人会去删一个 const),把真实
 *      调用点换回内联铸号,或删掉成功路径上的 x.forget(槽位永不收敛,复用已被后端
 *      消费的旧号)。本仓无 ESLint、tsc 未开 noUnusedLocals,悬空 const 别的门全看不见。
 *
 * 🔴 结构判定**一律跑在剥注释正文**上(2026-08-06 硬化)。上一版只有判据 3b 剥了,
 *   同一函数里的 direct / viaExecutor / storageKey / 判据 4 仍读原文,实测走私路径:
 *   删掉真 store、把 `createStableMutationExecutor(idempotencyKey, "k")` 挪进注释 →
 *   viaExecutor 命中 → 整个文件被 `continue` 放行,持久化已经没了而门是绿的。
 *   同理由把 direct 从「文中提到模块名」收紧成「真 import 了 create* 符号」——
 *   字符串里提一嘴、或本地同名桩 + 残留 import 都不再算数。
 *   剥除器自身由**判据 0b 自检**钉住:它一死,整张门就是摆设。
 *
 * 台账写在本脚本(不写在被查文件里),每条必须写理由。新增命中 = 要么迁到共享 store,
 * 要么在 KNOWN 里补一行并说清为什么不需要持久化。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "./lib/strip-comments.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCAN_DIRS = ["app", "lib"];
const SHARED_STORE = "lib/admin/pending-mutation-store.ts";
const EXECUTOR_MODULE = "lib/admin/stable-mutation.ts";
const VIEWS = "app/components/domain-views";

/** 已迁到共享 store 的文件:必须仍 import 它,且不得再出现裸内存态幂等键。 */
const MIGRATED = [
  // B6 日报备注与导出、L7 下载统计导出、H6 礼品码批次操作均保留原命令供查回。
  "app/_console/overview/daily-report/operations.ts",
  // I8 官网发布、回滚、图片上传写前落盘，结果未知时保留原命令供核对。
  "lib/admin/i8-website-client.ts",
  "app/components/domain-views/l-tabs/use-l7-export.ts",
  "app/components/domain-views/h-tabs/h6-create-host.tsx",
  "app/components/domain-views/h-tabs/h6-detail-actions.ts",
  "lib/admin/a4-client.ts",
  // C7 robot writes keep the original command per receipt scope for checks after unknown outcomes; same-key retry within 24h.
  "app/components/domain-views/c7/c7-command.ts",
  // Payment policy changes retain the original command for query-only audit recovery after unknown outcomes.
  "lib/admin/payment-password-client.ts",
  // Order-payment policy and revalidation retain immutable owner/payload/key after unknown outcomes; same-key retry is time bounded.
  "lib/admin/purchase-payment-client.ts",
  // These callers keep durable attempts and release them only after their authoritative readback.
  "lib/admin/cregis-deposit-proposals.ts",
  "app/components/domain-views/j-tabs/j1-killswitch.tsx",
  // Phone operations retain original payload/key after expiry for GET-only recovery.
  "lib/admin/phone-replacement-client.ts",
  // E6 policy proposals recover their original A2 ticket by exact key, including archived evidence.
  "app/components/domain-views/e-tabs/phone-replacement-policy-panel.tsx",
  // Promotions retain the original command payload and key until authoritative resource readback.
  "lib/admin/promotion-client.ts",
  // Avatar drafts and self saves use durable stores; the actual self consumer is bound below.
  "lib/admin/account-avatar-pending.ts",
  // Exported group store is consumed by the actual M1 container.
  "lib/admin/support-group-client.ts",
  // C1 single-notification time correction retains the immutable command across unknown outcomes.
  "app/_console/users/search/[id]/notification-time-evidence.tsx",
  "lib/admin/a4-redrive-command.ts",
  "lib/admin/d-client.ts",
  "lib/admin/withdrawal-config-approval.ts",
  "lib/admin/user360-client.ts",
  "lib/admin/i-client.ts",
  "lib/admin/i9-important-notice-client.ts",
  "lib/admin/stable-mutation.ts",
  "lib/admin/f1-stable-write.ts",
  "lib/admin/f1-policy-change.ts",
  // H3 task-event bindings keep their key across an unknown write outcome before server readback.
  "lib/admin/h-client.ts",
  "lib/admin/h2-trial-approval.ts",
  "lib/admin/h7-voucher-approval.ts",
  "lib/admin/session-revocation-approval.ts",
  "lib/admin/g3-client.ts",
  "lib/admin/g3-market-command.ts",
  // J1/J2/J4 emergency writes retain their command key after an outcome-unknown refresh retry.
  "lib/admin/j-client.ts",
  "app/components/domain-views/c-tabs/c3-adjust.tsx",
  // A2：批准、驳回、撤回、机制参数和立即清理结果未知时保留原命令号和原内容，刷新后只能原样重试。
  "app/components/domain-views/a-tabs/a2-audit.tsx",
  // A3：参数写入在结果未知时必须保留同一幂等键，刷新后仍可安全重试。
  "lib/admin/a3-mutations.ts",
  "lib/admin/c5-security-commands.ts",
  // C1：导出名单结果未知时保留原命令号、条件和理由，刷新后按原操作重试。
  "app/components/domain-views/c-tabs/c1-search.tsx",
  "app/components/domain-views/d-tabs/d2-withdrawals.tsx",
  // D5：收紧结果未知时保留原命令号和原内容，刷新后按原操作重试。
  "lib/admin/d5-params-commands.ts",
  // D7 direct saves retain the immutable original values, version, reason and key until success or an explicit release.
  "lib/admin/d7-payout-vnd-commands.ts",
  "app/components/domain-views/l-tabs/l1-kpi.tsx",
  "app/components/domain-views/d-tabs/d3-treasury.tsx",
  // D6 汇率整组写入：结果未知时保留原值、版本号、理由和命令号，刷新后只能原样重试。
  "app/components/domain-views/d-tabs/d6-fx.tsx",
  // 资金储备和旧「可用资金与应付款」共用的注入、导出命令表，只建一份。
  "lib/admin/treasury-commands.ts",
  // F2 lifecycle retains the complete original proposal for explicit unknown-result recovery.
  "lib/admin/f2-activation-attempt.ts",
  // I5 三个页签的写入路：结果未知时保留完整原操作，刷新后仍能原样重试。
  "app/components/domain-views/i-tabs/i5-writes.tsx",
  "app/components/domain-views/j-tabs/j3-tamper.tsx",
  "app/components/domain-views/k-tabs/k1-multiaccount.tsx",
  "app/components/domain-views/k-tabs/k2-arbitrage.tsx",
  "app/components/domain-views/k-tabs/k3-rules.tsx",
  "app/components/domain-views/e-view.tsx",
  "app/components/domain-views/a-tabs/a9-developer-access.tsx",
  // C1 account-deletion review commands keep the same key for uncertain POST results.
  "lib/admin/account-deletion-client.ts",
  // A3 structured experience config keeps the same key for uncertain CAS updates.
  "lib/admin/platform-experience-client.ts",
  "app/components/domain-views/h-tabs/h2-trial.tsx",
  // S5a maintenance, pool assignment and rule CAS retain command keys across retries.
  "lib/admin/support-maintenance-commands.ts",
  // Transfer keeps number, target and reason until the original command is confirmed.
  "app/components/domain-views/m-tabs/m1-customer-transfer.tsx",
  // First assignment and the unbound policy recover through useSupportManagementCommand.
  "app/components/domain-views/m-tabs/m3-assign-advisor.tsx",
  "app/components/domain-views/m-tabs/m5-unbound-policy.tsx",
  "app/components/domain-views/m-tabs/m1-supervisor-pool.tsx",
  "app/components/domain-views/m-tabs/m3-dedicated-chat.tsx",
  "app/components/domain-views/m-tabs/m5-service-rules.tsx",
  "app/components/domain-views/m-tabs/m5-welcome-message.tsx",
  "app/components/domain-views/m-tabs/support-bulk-composer.tsx",
  "app/components/domain-views/m-tabs/support-random-assignment.tsx",
  "app/_console/users/search/[id]/page.tsx",
  // A3 App version writes are shared by the confirmation dialog and the platform recovery entry.
  "lib/admin/app-updates-client.ts",
  // 现行命令持有者（独立模块、页面内的 store 和 hook）。
  "app/components/domain-views/c-tabs/c2-actions.tsx",
  "app/components/domain-views/e-tabs/e1-state.ts",
  "app/components/domain-views/e-tabs/e2-pending.ts",
  "app/components/domain-views/e-tabs/e3-proposals.ts",
  "app/components/domain-views/e-tabs/hosting-centers.tsx",
  "app/components/domain-views/e-tabs/product-series.tsx",
  "app/components/domain-views/f-tabs/f4-ambassador-materials.tsx",
  "app/components/domain-views/g-tabs/g4-tier-confirm.tsx",
  "app/components/domain-views/m-tabs/m-message-journal.ts",
  "app/components/domain-views/m-tabs/perf-export-ports.ts",
  "lib/admin/a1-pending.ts",
  "lib/admin/a4-mutations.ts",
  "lib/admin/a6a7-mutations.ts",
  "lib/admin/b0-export-client.ts",
  "lib/admin/b1-commands.ts",
  "lib/admin/b5-commands.ts",
  "lib/admin/c1-sponsor-change.ts",
  "lib/admin/c6-regrisk-commands.ts",
  "lib/admin/e-domain-commands.ts",
  "lib/admin/e5-command.ts",
  "lib/admin/e6-command.ts",
  "lib/admin/f-reconfirmation.ts",
  "lib/admin/f1-rank-how-save.ts",
  "lib/admin/f2-approval.ts",
  "lib/admin/f3-placements-client.ts",
  "lib/admin/g2-exchange-command.ts",
  "lib/admin/g4-direct-command.ts",
  "lib/admin/g7-direct-command.ts",
  "lib/admin/h1-mutations.ts",
  "lib/admin/h4-command-store.ts",
  "lib/admin/h7-voucher-mutation.ts",
  "lib/admin/h8-reward-mutation.ts",
  "lib/admin/h9-command.ts",
  "lib/admin/i3-cap-commands.ts",
  "lib/admin/i4-document-commands.ts",
  "lib/admin/i4-section-commands.ts",
  "lib/admin/i6-reward-range-commands.ts",
  "lib/admin/k4-command.ts",
  "lib/admin/l3-detail-export.ts",
  "lib/admin/l4-network-export.ts",
  "lib/admin/l5-task-commands.ts",
  "lib/admin/m-pending-commands.ts",
  "lib/admin/use-g-param-approval.ts",
  "lib/admin/use-h5-mutations.ts",
];

/**
 * 存量台账。verdict:
 *   "debt"            —— 同族内存态幂等键,刷新即失效,待专项 sprint 迁到共享 store。
 *   "not-idempotency" —— 不是幂等键容器(派生索引 / 纯展示态),不需要持久化。
 * key = `<相对路径>#<标识符>`(**不写行号**:并发改动会漂移)。
 */
const KNOWN = {
  "app/_console/users/search/[id]/page.tsx#DETAIL_ANCHOR_TABS": { verdict: "not-idempotency", reason: "用户详情的锚点到页签映射" },
  "app/components/domain-views/a-tabs/a2-audit.tsx#h6ApprovalReasons": { verdict: "not-idempotency", reason: "礼品码批次复检后供重新确认的理由草稿，原审批命令由 a2Commands 保存" },
  "app/components/domain-views/h-tabs/h6-create-host.tsx#forbiddenQueries": { verdict: "not-idempotency", reason: "仅按已有命令号缓存无权查询的提示，原申请由 pending 保存" },
  "app/components/domain-views/i-tabs/i9-important-notices.tsx#rejectedDrafts": { verdict: "not-idempotency", reason: "原操作被明确拒绝或查回的是另一份内容时，按模板留住还没保存的编辑草稿供重新打开；原命令和命令号由 pending-mutation-store 保存" },
  "app/components/domain-views/m-tabs/m1-live-service.tsx#pendingKeyRef": { verdict: "not-idempotency", reason: "记录键盘触发重试的区域和按钮，供恢复焦点" },
  "app/components/domain-views/m-tabs/m3-gift-codes.tsx#pendingFocusAction": { verdict: "not-idempotency", reason: "记录复制礼品码后要聚焦的元素和兑换单号" },
  "app/components/domain-views/m-tabs/m3-gift-codes.tsx#copyCellRefs": { verdict: "not-idempotency", reason: "按兑换单号索引复制单元格，供判断焦点位置" },
  "app/components/domain-views/m-tabs/m3-gift-codes.tsx#copyButtonRefs": { verdict: "not-idempotency", reason: "按兑换单号索引复制按钮，供恢复焦点" },
  "app/components/domain-views/m-tabs/m3-gift-codes.tsx#copyRawRefs": { verdict: "not-idempotency", reason: "按兑换单号索引手动复制的文本元素，供聚焦和选中" },
  "app/components/kit/toast-host.tsx#announcedBy": { verdict: "not-idempotency", reason: "记每条提示由哪个提示区播报过，弹窗关掉后页面不再重复播报；提示离开队列即删除" },
  "app/components/shell/use-service-badges.ts#reads": { verdict: "not-idempotency", reason: "按会话复用在途客服待办读取请求，刷新后重新读取" },
  "app/components/shell/use-service-badges.ts#polls": { verdict: "not-idempotency", reason: "按会话共享客服待办轮询和订阅，最后一个订阅退出后释放" },
  "app/dev-preview/home/folds-fixtures.ts#PEAK_ROLLED_REGISTRATIONS": { verdict: "not-idempotency", reason: "首页开发预览按日期读取的注册人数样例" },
  "app/components/domain-views/c7/c7-command.ts#observations": { verdict: "not-idempotency", reason: "只存回执查询的显示结果（已生效、被拒绝、没有查到等），原命令和命令号由 pending-mutation-store 保存，刷新后重新查询" },
  "app/components/domain-views/d-tabs/d2-withdrawals.tsx#failedReviewDrafts": { verdict: "not-idempotency", reason: "查到原操作失败后仅回填新确认的理由与表单，原命令与恢复由 pendingKeys 管理" },
  "app/components/domain-views/a-tabs/a2-audit.tsx#refusedPayoutReasons": { verdict: "not-idempotency", reason: "发放审批明确拒绝后供再次确认的理由草稿，原决定仍由 a2Commands 保存" },
  "app/components/domain-views/a-tabs/a2-audit.tsx#e1CoverageRefusalReasons": { verdict: "not-idempotency", reason: "覆盖率明确拒绝后供核查的理由草稿，原决定仍由 a2Commands 保存" },
  "app/components/domain-views/a-tabs/a2-audit.tsx#decisionRetryRefusals": { verdict: "not-idempotency", reason: "按已有编号缓存重试拒绝提示，原决定仍由 a2Commands 保存" },
  "app/components/domain-views/a-tabs/a2-audit.tsx#quotaApprovalConflicts": { verdict: "not-idempotency", reason: "按审批票缓存已读额度冲突原因，原决定仍由 a2Commands 保存" },
  "app/components/domain-views/a-tabs/a2-f5-current.tsx#readings": { verdict: "not-idempotency", reason: "F5 当前读数缓存，按读取世代回填" },
  "app/components/domain-views/a-tabs/a6-grants.tsx#DOMAIN_ICON": { verdict: "not-idempotency", reason: "导航域图标映射" },
  "app/components/domain-views/a-tabs/a7-menus.tsx#DOMAIN_ICON": { verdict: "not-idempotency", reason: "菜单域图标映射" },
  "app/components/domain-views/a-tabs/a7-menus.tsx#ONLINE_PAGES": { verdict: "not-idempotency", reason: "已上线页面地址表,由 CONSOLE_NAV 静态生成、只读,不存命令状态" },
  "app/components/domain-views/e-tabs/e6-mutations.tsx#editors": { verdict: "not-idempotency", reason: "编辑器开关和重开回调，写命令由 E6 共享存储管理" },
  "app/components/domain-views/e-tabs/product-series.tsx#checkingCommand": { verdict: "not-idempotency", reason: "抑制同一编号并发查询，原申请由 operations 持久保存" },
  "app/components/domain-views/h-tabs/h3-quest-tasks.tsx#recoveryDrafts": { verdict: "not-idempotency", reason: "供重新确认的草稿，未决原请求由 H3 共享命令表恢复" },
  "app/components/domain-views/h-tabs/h4-edit-guard.tsx#editors": { verdict: "not-idempotency", reason: "未保存编辑器及其离开回调" },
  "app/components/domain-views/i-tabs/i3-campaign.tsx#capDrafts": { verdict: "not-idempotency", reason: "已结案后的上限填写草稿，原提案由 i3-cap-commands 管理" },
  "app/components/domain-views/i-tabs/i4-trust.tsx#materialReads": { verdict: "not-idempotency", reason: "PDF 核查读请求的互斥表，原上传由 i4-document-commands 管理" },
  "app/components/domain-views/j-tabs/j4-sop.tsx#executionDrafts": { verdict: "not-idempotency", reason: "已核对结论后的依据和触发背景草稿，原请求由 j-client 保存" },
  "app/components/domain-views/l-tabs/l2-funnel-views.tsx#LANGUAGE_NAME": { verdict: "not-idempotency", reason: "语言列和图表名称映射" },
  "app/components/domain-views/l-tabs/l2-scope-text.ts#LANGUAGE_NAME": { verdict: "not-idempotency", reason: "筛选摘要语言名称映射" },
  "app/components/domain-views/m-tabs/m1-analytics-workbench.tsx#pendingTabFocus": { verdict: "not-idempotency", reason: "切换页签后恢复焦点的标记" },
  "app/components/domain-views/m-tabs/m1-customer-transfer.tsx#transferNotes": { verdict: "not-idempotency", reason: "查询转绑结果的反馈文字，原操作由 transferCommands 管理" },
  "app/components/domain-views/m-tabs/m1-personal-workbench.tsx#failedMaintenance": { verdict: "not-idempotency", reason: "明确未执行后回填的理由草稿，待确认命令由 maintenanceCommands 管理" },
  "app/components/domain-views/m-tabs/m1-personal-workbench.tsx#latestDetailSuccess": { verdict: "not-idempotency", reason: "详情读回代次，防止旧响应覆盖新数据" },
  "app/components/domain-views/m-tabs/m3-dedicated-chat.tsx#flights": { verdict: "not-idempotency", reason: "发送互斥、临时附件和既有编号引用，原消息由 m-message-journal 持久保存" },
  "app/components/domain-views/m-tabs/m4-kb-sla.tsx#continuedCommand": { verdict: "not-idempotency", reason: "标记正在继续填写的已结案 FAQ 草稿，未知写入从 mCommands 恢复" },
  "app/components/domain-views/m-view.tsx#customerReads": { verdict: "not-idempotency", reason: "按客户合流在途会话详情 GET" },
  "lib/admin/c1-sponsor-change.ts#knownSponsorTickets": { verdict: "not-idempotency", reason: "已读 A2 票据和对象缓存，未决原提案由 sponsorCommands 管理" },
  "lib/admin/c1-sponsor-change.ts#pending": { verdict: "not-idempotency", reason: "单次 A2 队列 GET 按票号建立的投影索引" },
  "lib/admin/error-messages.ts#READ_ERRORS_BY_WRITE_MESSAGE": { verdict: "not-idempotency", reason: "读取错误文案查表" },
  "lib/admin/funnel-conversion.ts#FUNNEL_EVENT_NAMES": { verdict: "not-idempotency", reason: "漏斗事件名映射" },
  "lib/admin/h4-mutations.ts#fresh": { verdict: "not-idempotency", reason: "当前读取代次和新鲜度" },
  "lib/admin/h4-mutations.ts#observations": { verdict: "not-idempotency", reason: "已读审批票投影，未决原请求由 h4CommandStores 保留" },
  "lib/admin/h4-mutations.ts#receiptStates": { verdict: "not-idempotency", reason: "回查展示状态，未决原请求由 h4CommandStores 保留" },
  "lib/admin/ops-dashboard-client.ts#ACCOUNT_ALERT_TITLES": { verdict: "not-idempotency", reason: "账户安全告警标题查表" },
  "lib/admin/ops-dashboard-client.ts#pending": { verdict: "not-idempotency", reason: "一次告警读取里还没送达的各路显示回调，只读，没有写操作" },
  "app/components/shell/page-transition.tsx#RETAINED_ROUTES": { verdict: "not-idempotency", reason: "切走后保留内容的页面路径表" },
  "lib/admin/retry-rejected.ts#REPLAY_REJECTED_FACTS": { verdict: "not-idempotency", reason: "重试拒绝原因文案查表" },
  "lib/admin/use-h-conflict-draft.ts#openers": { verdict: "not-idempotency", reason: "按对象索引重开确认框的回调" },
  "lib/admin/use-h3-mutations.ts#confirmedTickets": { verdict: "not-idempotency", reason: "已核实的审批票投影，原请求由 h3CommandStorage 保存" },
  "lib/admin/use-h3-mutations.ts#approvedReads": { verdict: "not-idempotency", reason: "已批准记录的读请求代次" },
  "lib/admin/use-terminal-drafts.ts#drafts": { verdict: "not-idempotency", reason: "确证未执行后按对象回填重新确认的草稿" },
  "lib/store/ui.ts#toastTimers": { verdict: "not-idempotency", reason: "提示条寿命定时器" },
  "app/components/domain-views/m-tabs/m1-overview.tsx#pendingCommandRef": { verdict: "not-idempotency", reason: "弹窗冻结输入与逻辑槽标识；实际 HTTP 键由 m-view 的共享 mCommands 按含版本的 value/reason 跨刷新恢复，真实 writer/sink 回归覆盖同输入保号与版本变更换号" },
  // ---- not-idempotency:不是命令号容器 ----
  "lib/admin/pending-mutation-store.ts#slotStores": { verdict: "not-idempotency", reason: "按 storageKey 复用槽位存储实例,不存命令号;命令号仍在 sessionStorage,刷新后实例重建" },
  "app/components/domain-views/m-tabs/m5-scripts.tsx#pendingReplyTemplateDraftIds": { verdict: "not-idempotency", reason: "话术草稿的本地临时 id,非 Idempotency-Key,不入后端去重" },
  "lib/admin/registry/index.ts#BY_PATH": { verdict: "not-idempotency", reason: "registry 路由→模块的派生只读索引,进程内重建即可" },
  "app/components/domain-views/m-tabs/support-avatar.tsx#missing": { verdict: "not-idempotency", reason: "M-5:头像 GET 返回 404 后的短期负缓存(带 TTL),避免重复请求不存在的头像;不是写命令号,丢了只是多发一次 GET" },
  // ---- 2026-08-06 merge origin/main 带入(B 域看板读路径,与命令幂等无关)----
  "lib/admin/b-client.ts#cachedDashboards": { verdict: "not-idempotency", reason: "看板响应读缓存(stale-while-revalidate),丢了只是多发一次 GET,不承载重试/入账语义" },
  "lib/admin/b-client.ts#inflightDashboards": { verdict: "not-idempotency", reason: "在途 GET 去重(同 key 并发合流),不是写命令号容器" },
  "lib/admin/b-client.ts#dashboardSubscribers": { verdict: "not-idempotency", reason: "订阅者回调注册表,纯进程内派发,无持久化意义" },
};

/**
 * 解析出文件里**运行期真正可用**的 import 绑定名(来自指定模块)。
 *
 * 三条都必须成立才算数,少一条就是 2026-08-06 独立验收抓到的 P0 走私路径:
 *   1. **不是 `import type`** —— 类型导入运行时被擦除,调用点用的必然是别的东西。
 *   2. **没有被 `as` 改名** —— `{ createSlotAttemptStore as _unused }` 之后,调用点写的
 *      `createSlotAttemptStore` 完全可以是同文件里另一个本地桩。「导入过这个名字」与
 *      「调用点用的是这个绑定」之间必须有连线。
 *   3. **模块路径精确解析到目标文件** —— 子串判据会放行自造的
 *      `probe-pending-mutation-store.ts` / `fake/pending-mutation-store.ts`。
 */
const EXPORTED_PENDING_STORES = {
  "lib/admin/account-avatar-pending.ts#selfAvatarCommands": {
    consumer: "app/components/domain-views/m-tabs/self-avatar-editor.tsx",
  },
  "lib/admin/support-maintenance-commands.ts#maintenanceCommands": {
    consumer: "app/components/domain-views/m-tabs/m1-personal-workbench.tsx",
  },
  "lib/admin/support-group-client.ts#groupPendingCommands": {
    consumer: "app/components/domain-views/m-tabs/m1-group-management.tsx",
  },
  "lib/admin/f1-stable-write.ts#fDirectCommands": {
    consumer: "lib/admin/f5-export-operation.ts",
  },
  "lib/admin/f2-activation-attempt.ts#f2ActivationAttempts": {
    consumer: "lib/admin/f2-approval.ts",
    // F2 shares cleanup and durable readback between the activation and the other proposal stores.
    receiver: {
      selection: /\bconst storeFor = \(slot: string\) => slot === F2_ACTIVATION_SLOT \? f2ActivationAttempts : fCommands;/,
      pattern: "\\bstoreFor\\([^()]+\\)",
    },
  },
  "lib/admin/m-pending-commands.ts#mCommands": {
    consumer: `${VIEWS}/m-view.tsx`,
    methods: ["remember", "forget"],
  },
  [`${VIEWS}/e-tabs/e1-state.ts#e1Commands`]: { consumer: `${VIEWS}/e-tabs/e1-page.tsx` },
  [`${VIEWS}/e-tabs/e1-state.ts#e1MonthlyCommands`]: {
    consumer: `${VIEWS}/e-tabs/e1-page.tsx`,
    methods: ["remember", "isDurablyStored"],
    receiver: {
      selection: /\bconst store = record\.fingerprint\.startsWith\("sku\|"\) \? e1MonthlyCommands : e1Commands;/,
      pattern: "\\bstore",
    },
  },
  [`${VIEWS}/e-tabs/e1-state.ts#e1MediaCommands`]: { consumer: `${VIEWS}/e-tabs/e1-editor.tsx` },
  [`${VIEWS}/e-tabs/e2-pending.ts#e2Commands`]: { consumer: `${VIEWS}/e-tabs/e2-tasks.tsx` },
  "lib/admin/e6-command.ts#e6Commands": { consumer: `${VIEWS}/e-tabs/e6-mutations.tsx`, alias: "commands" },
  "lib/admin/k4-command.ts#k4Commands": { consumer: `${VIEWS}/k-tabs/k4-scoring.tsx` },
  "lib/admin/l3-detail-export.ts#l3DetailCommands": { consumer: `${VIEWS}/l-tabs/l3-finance.tsx` },
  "lib/admin/l5-task-commands.ts#l5TaskCommands": { consumer: `${VIEWS}/l-tabs/l5-export.tsx` },
};
function exportedStoreCallCode(rel, ident, producerCode, binding, factory) {
  if (!new RegExp(`export\\s+const\\s+${escapeRegex(ident)}\\s*=\\s*${factory}\\b`).test(producerCode)) return "";
  const consumer = path.join(ROOT, binding.consumer);
  const consumerCode = readCode(binding.consumer);
  if (!runtimeBindings(consumerCode, consumer, rel, binding.alias && [ident, binding.alias]).has(binding.alias ?? ident)) return "";
  return consumerCode;
}

function runtimeBindings(code, fromFile, targetRel, explicitAlias) {
  const target = path.join(ROOT, targetRel).replace(/\.tsx?$/, "");
  const bindings = new Set();
  for (const match of code.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
    const [, typeOnly, clause, specifier] = match;
    if (typeOnly) continue;
    let resolved;
    if (specifier.startsWith("@/")) resolved = path.join(ROOT, specifier.slice(2));
    else if (specifier.startsWith(".")) resolved = path.resolve(path.dirname(fromFile), specifier);
    else continue; // 裸包名不可能是本仓模块
    if (resolved.replace(/\.tsx?$/, "") !== target) continue;
    for (const raw of clause.split(",")) {
      const part = raw.trim();
      if (explicitAlias) {
        const [imported, local] = explicitAlias.map(escapeRegex);
        if (new RegExp(`^${imported}\\s+as\\s+${local}$`).test(part)) bindings.add(explicitAlias[1]);
      }
      if (!part || /^type\b/.test(part) || /\bas\b/.test(part)) continue;
      if (/^[A-Za-z_$][\w$]*$/.test(part)) bindings.add(part);
    }
  }
  return bindings;
}

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasCall = (code, name) => new RegExp(`(?:^|[^\\w$.]|\\.\\.\\.)${escapeRegex(name)}\\s*\\(`).test(code);
function stripSourceComments(source) {
  // A route glob in a full-line comment must not open a block that eats the code
  // through the next real block comment (h-client's H3 mission store).
  return stripComments(source.replace(/^[ \t]*\/\/[^\r\n]*/gm, line => line.replace(/\/\*/g, "  ")));
}
function readCode(rel) {
  const file = path.join(ROOT, rel);
  return fs.existsSync(file) ? stripSourceComments(fs.readFileSync(file, "utf8")) : "";
}

function requireCalls(rel, code, calls, context) {
  for (const call of calls) {
    if (!hasCall(code, call)) failures.push(`${rel} ${context}缺少 ${call}( 调用`);
  }
}

// The old entry points still delegate writes to these modules. Check the exact import
// and its invocation separately from the checks on the storage owner.
const DELEGATED_CALLS = [
  ["lib/admin/device-rank-client.ts", "lib/admin/h9-command.ts", ["createH9Command", "sendH9Command"]],
  ["lib/admin/h9-client.ts", "lib/admin/h9-command.ts", ["createH9Command", "sendH9Command"]],
  ["lib/admin/event-rules-client.ts", "lib/admin/h4-mutations.ts", ["h4CommandRequest"]],
  ["lib/admin/genesis-raffle-client.ts", "lib/admin/h4-mutations.ts", ["h4CommandRequest"]],
  ["lib/admin/g4-client.ts", "lib/admin/g4-direct-command.ts", ["executeG4DirectCommand"]],
  ["lib/admin/g7-client.ts", "lib/admin/g7-direct-command.ts", ["executeG7DirectCommand"]],
  [`${VIEWS}/a-tabs/a1-accounts.tsx`, "lib/admin/a1-pending.ts", ["sendA1Pending", "a1PendingCommands.list"]],
  [`${VIEWS}/a-tabs/a7-menus.tsx`, "lib/admin/a6a7-mutations.ts", ["useRbacCommands"]],
  [`${VIEWS}/c-tabs/c6-regrisk.tsx`, "lib/admin/c6-regrisk-commands.ts", ["pendingC6Commands", "submitC6Command"]],
  [`${VIEWS}/f-view.tsx`, "lib/admin/f2-approval.ts", ["sendF2Proposal"]],
  [`${VIEWS}/h-tabs/h8-referral-rewards.tsx`, "lib/admin/h8-reward-mutation.ts", ["pendingH8RewardCommands", "sendH8RewardCommand"]],
  [`${VIEWS}/i-tabs/i3-campaign.tsx`, "lib/admin/i3-cap-commands.ts", ["pendingI3CapCommands", "proposeI3Cap"]],
  [`${VIEWS}/i-tabs/i4-trust.tsx`, "lib/admin/i4-section-commands.ts", ["pendingI4SectionCommands", "proposeI4Section"]],
  [`${VIEWS}/i-tabs/i4-documents.tsx`, "lib/admin/i4-document-commands.ts", ["pendingI4DocumentCommands", "submitI4Document"]],
  [`${VIEWS}/k-tabs/k4-scoring.tsx`, "lib/admin/k4-command.ts", ["saveK4Operation", "k4Commands.list"]],
  [`${VIEWS}/j-tabs/j3-tamper.tsx`, "lib/admin/j-client.ts", ["getJ3PendingCommand", "retryJ3Command"]],
  ["app/_console/overview/risk-radar/page.tsx", "lib/admin/b5-commands.ts", ["pendingB5Commands", "executeB5Command"]],
  [`${VIEWS}/a-tabs/app-version-command.tsx`, "lib/admin/app-updates-client.ts", ["pendingAppVersionWrite", "sendAppVersionWrite"]],
  [`${VIEWS}/a-tabs/app-version-manager.tsx`, "lib/admin/app-updates-client.ts", ["pendingAppVersionWrite", "sendAppVersionWrite", "releaseAppVersionWrite"]],
  ["lib/admin/use-h3-mutations.ts", "lib/admin/h-client.ts",
    ["h3CommandStorage.list", "h3CommandStorage.remember", "h3CommandStorage.durable", "h3CommandStorage.forget"]],
];

// Slot wrappers delegate resolve/forget to the same backing instance. Exported
// wrappers must retain those calls at the actual consumer, including the two
// explicit aliases in the E domain.
const SLOT_WRAPPERS = {
  "lib/admin/f1-stable-write.ts#commandAttempts": { backing: "fDirectCommands" },
  "lib/admin/f2-approval.ts#commandAttempts": { backing: "fCommands", consumer: `${VIEWS}/f-view.tsx` },
  "lib/admin/e-domain-commands.ts#eDomainCommandAttempts": {
    backing: "eDomainLegacyCommands", consumer: `${VIEWS}/e-view.tsx`, alias: "commandAttempts",
  },
  "lib/admin/e-domain-commands.ts#e5LegacyCommandAttempts": {
    backing: "e5LegacyCommands", consumer: "lib/admin/e5-stable-device-command.ts", alias: "commandAttempts",
  },
};

const H3_STORES = {
  config: "h3ConfigCommands",
  mission: "h3MissionCommands",
  binding: "h3BindingCommands",
  region: "h3WeeklyRegionProposals",
};
const M5_HOOK = "lib/admin/use-m5-management-command.ts";
const M5_STORES = {
  [`${VIEWS}/m-tabs/m5-service-rules.tsx`]: "ruleCommands",
  [`${VIEWS}/m-tabs/m5-welcome-message.tsx`]: "welcomeCommands",
};
const J3_COMPAT = `${VIEWS}/j-tabs/j3-tamper.tsx#commandAttempt`;
const RBAC_STORES = ["a6Commands", "a7Commands"];

/** 顶层逗号拆实参(括号 / 方括号 / 花括号内的逗号不算)。容尾逗号与折行 —— 二者都是合法排版。 */
function splitArgs(raw) {
  const args = [];
  let depth = 0;
  let current = "";
  for (const char of raw) {
    if ("([{".includes(char)) depth += 1;
    else if (")]}".includes(char)) depth -= 1;
    if (char === "," && depth === 0) { args.push(current.trim()); current = ""; continue; }
    current += char;
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

/**
 * 这个实参是不是非空字符串?字面量直接看;具名常量回本文件查它的定义。
 * (把 storageKey 抽成常量是日常重构,上一版的单条正则会把它误判成「没传 storageKey」。)
 */
function nonEmptyStringLiteral(arg, code) {
  if (!arg) return false;
  const literal = arg.match(/^["'`]([^"'`]*)["'`]$/);
  if (literal) return literal[1].length > 0;
  if (!/^[A-Za-z_$][\w$]*$/.test(arg)) return false;
  const declared = code.match(new RegExp(`(?:const|let)\\s+${arg.replace(/\$/g, "\\$")}\\s*(?::[^=]+)?=\\s*["'\`]([^"'\`]*)["'\`]`));
  return !!declared && declared[1].length > 0;
}

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", ".next", ".trash", ".claude", ".git"].includes(entry.name)) continue;
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** 命令号语义的标识符词表。只用于「容器形态本身不足以判定」的宽匹配上。 */
const COMMAND_IDENT = /pending|command|idempotenc|attempt|uncertain|fingerprint/i;

// 命中形态:标识符 + 可变命令状态容器。Map 形态刻意不按变量名过滤 —— 靠改名就能绕过的判据等于没有判据。
const PATTERNS = [
  { kind: "useRef-map", re: /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*useRef\s*(?:<[^=]*?>\s*)?\(\s*new\s+Map\b/g },
  { kind: "useRef-map-generic", re: /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*useRef\s*<\s*Map\b/g },
  { kind: "module-map", re: /^(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*new\s+Map\b/gm },
  // 任意缩进(含闭包内)的 `const x = new Map`,再按名字筛出命令号语义的;
  // 注意名字判定不能要求前缀字符,`pendingKeys` 这种以关键词开头的曾被漏掉。
  { kind: "scoped-command-map", re: /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*new\s+Map\b/g, identMustMatch: COMMAND_IDENT },
  { kind: "state-fingerprint", re: /(?:const|let)\s*\[\s*([A-Za-z_$][\w$]*)[^\]]*\]\s*=\s*useState\s*<[^>]*fingerprint/g },
  // ↓ 2026-08-04 补:只认 `new Map` 是**判据自身的漏洞** —— 单槽位命令号根本不用 Map,
  //   `useRef<string|null>(null)` / `useRef<{fingerprint,key}|null>(null)` / `useRef<Record<string,string>>({})`
  //   这三种写法当时整片扫不到(B2 预测配置 / B3 保存视图 / B5 挤兑阈值 / C1 昵称重置 / J3 阈值与导出
  //   / K3 沙盒模拟全在盲区)。形态不足以判定语义,故按标识符词表收敛。
  { kind: "useRef-slot", re: /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*useRef\s*(?:<[^=]*?>\s*)?\(\s*null\s*\)/g, identMustMatch: COMMAND_IDENT },
  { kind: "useRef-record", re: /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*useRef\s*<\s*(?:Record|\{)[^=]*?>\s*\(\s*\{\s*\}\s*\)/g, identMustMatch: COMMAND_IDENT },
  { kind: "module-record", re: /^(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*:\s*Record<[^=]*>\s*=\s*\{\s*\}/gm, identMustMatch: COMMAND_IDENT },
];

const files = SCAN_DIRS
  .map((dir) => path.join(ROOT, dir))
  .filter(fs.existsSync)
  .flatMap(walk);

const hits = new Map(); // key -> { file, ident, kinds:Set }
for (const file of files) {
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  // 扫描面同样剥注释:注释掉的 `const pendingFoo = new Map()` 不是运行时容器,
  // 却会逼台账为一段死代码常驻一行(判据 2 的反向噪声)。真容器不可能活在注释里。
  const src = stripSourceComments(fs.readFileSync(file, "utf8"));
  for (const { kind, re, identMustMatch } of PATTERNS) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(src)) !== null) {
      if (identMustMatch && !identMustMatch.test(match[1])) continue;
      const key = `${rel}#${match[1]}`;
      if (!hits.has(key)) hits.set(key, { file: rel, ident: match[1], kinds: new Set() });
      hits.get(key).kinds.add(kind);
    }
  }
}

const failures = [];

// 判据 0:扫描器自身没瞎(空集全过是哨兵最常见的假绿形态)。
if (files.length < 50) failures.push(`扫描文件数异常偏低(${files.length}),扫描器或目录结构可能已失效`);
if (hits.size === 0) failures.push("候选命中为 0:判据已失效(存量台账非空,不可能一个都扫不到)");

// 判据 0b:剥注释器自检。下面每一条结构判据都建立在它之上 —— 它一失效,注释走私就全线放行,
//   而门照样打印 PASS。探针刻意用 **CRLF**:按行 `split("\n").map(l => l.replace(/\/\/.*$/, ""))`
//   这种写法在 CRLF 文件上从来剥不掉行注释(`.` 不匹配 \r),本仓文件正是 CRLF,踩过。
{
  // 🔴 每种注释放**两处**(2026-08-06 独立验收 P1):只放一处时,「全局替换」和「只替换第一处」
  //   的行为完全一样 —— 两条正则各自丢掉 `g` 标志,自检照样绿,而真实文件里除第一处外的
  //   成百上千条注释原样留在 code 里 = 全线走私放行。第二处(带 2 后缀)就是为此存在的。
  // 探针名刻意**互不为子串**(headLine / tailLine,不是 x / x2)—— 用 includes 判定时
  // `x2` 里含着 `x`,两条分支会串味,红是红了却报错原因(本轮红测实测抓到)。
  const probe = 'const a = 1;\r\n// /route/* const headLineSmuggle = createSlotAttemptStore({ storageKey: "x" });\r\n'
    + 'const b = 2;\r\n// const tailLineSmuggle = createSlotAttemptStore({ storageKey: "x2" });\r\n'
    + 'const url = "https://nexion.example/pending-mutation-store";\r\n'
    + '/* const headBlockSmuggle = createPendingMutationStore({ storageKey: "y" }); */\r\n'
    + 'const c = 3;\r\n/* const tailBlockSmuggle = createPendingMutationStore({ storageKey: "y2" }); */\r\n';
  const stripped = stripSourceComments(probe);
  if (stripped.includes("headLineSmuggle")) {
    failures.push("剥注释器对 CRLF 行注释失效 → 所有结构判据都可被「声明挪进注释」走私(须为 /gm 形式)");
  } else if (stripped.includes("tailLineSmuggle")) {
    failures.push("剥注释器只剥掉第一条行注释(行注释正则丢了 g 标志)→ 其余注释全部原样留在判定文本里");
  }
  if (stripped.includes("headBlockSmuggle")) {
    failures.push("剥注释器没剥块注释 → 结构判据可被 /* */ 走私");
  } else if (stripped.includes("tailBlockSmuggle")) {
    failures.push("剥注释器只剥掉第一段块注释(块注释正则丢了 g 标志)→ 其余块注释全部漏网");
  }
  if (!stripped.includes("https://nexion.example/pending-mutation-store")) {
    failures.push("剥注释器误伤 :// 协议串(丢了 (^|[^:]) 守卫)→ 正常代码被当注释吃掉,判据会误红");
  }
  if (!stripped.includes("const b = 2;")) failures.push("行注释内的路由通配符被当作块注释开头，误删了后续代码");
  // html 分支只有 uni-storage-key-sentinel 的 .vue 面用,那边没有自检 —— 摘掉它三门全绿,
  // 所以由本门代管(共享 lib 的每一半都得有人钉,2026-08-06 独立验收 P2)。
  if (stripComments("<!-- <template>x</template> -->keep", { html: true }).includes("<template>")) {
    failures.push("剥注释器的 html 分支失效 → uni-storage-key-sentinel 的 .vue 面判定可被 <!-- --> 走私");
  }
}

// 判据 1:未登记的命中一律红。
for (const [key, hit] of hits) {
  if (!KNOWN[key]) {
    failures.push(`未登记的内存态命令状态容器:${key}(形态 ${[...hit.kinds].join("+")})`
      + ` → 迁到 ${SHARED_STORE},或在 scripts/pending-idempotency-key-sentinel.mjs 的 KNOWN 里补一行并写明理由`);
  }
}

// 判据 2:台账里有、代码里没有 → 台账失真(改名/删除都必须同步台账)。
for (const key of Object.keys(KNOWN)) {
  if (!hits.has(key)) failures.push(`台账条目已在代码中消失:${key} → 若已迁移/删除,请同步删掉该台账行(并按需加入 MIGRATED)`);
}

// 判据 3:已迁移文件不得回退。两条合法路径:
//   直接 —— import 共享 store 并 create{PendingMutation,SlotAttempt}Store;
//   间接 —— 给 createStableMutationExecutor 传非空 storageKey 或当前文件创建的持久化 store。
let storeIdents = 0; // 判据 3b 实际核过调用点的标识符数(0 = 判据失效,PASS 必打样本量)
const checkedStores = new Set();
for (const rel of MIGRATED) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) { failures.push(`MIGRATED 文件缺失:${rel}`); continue; }
  // 🔴 本块**全部**判据打在剥注释正文 `code` 上(2026-08-06 硬化;上一版只有 3b 剥了):
  //   `inlineMint( // was: h9Attempts.resolve(` —— 真实调用已回退成内联铸号、同行注释残留旧
  //   调用文本,不剥就假绿。同族走私还有「把 import / executor 调用整行挪进注释」。
  const code = readCode(rel);
  // 🔴 判「绑定去向」,不判「名字出现过」(2026-08-06 独立验收 3×P0)。
  //   上一版只要求「花括号里出现过这个符号 + 路径含这段子串」,三条路全通,且 tsc 与迁移契约
  //   测试一并骗过:① `{ X as _unused }` + 同文件另写一个同名本地桩接管全部调用点;
  //   ② 路径指向自造的 `probe-pending-mutation-store.ts`(子串照样命中);③ `import type`
  //   运行时根本不存在绑定却被当真。下面改成解析出**真正可用的运行期绑定名**再判。
  const storeBindings = runtimeBindings(code, full, SHARED_STORE);
  const importsStore = ["createPendingMutationStore", "createSlotAttemptStore"].some((name) => storeBindings.has(name));
  const callsStore = [...storeBindings].some((name) =>
    new RegExp(`\\b${name}\\s*(?:<(?:[^<>]|<[^<>]*>)*>)?\\s*\\(`).test(code));
  const direct = importsStore && callsStore;

  // executor 间接路径:同样按真绑定判,且**不再发免检金牌**(原来命中即 continue,
  // 于是一个从不被调用的悬空 executor 常量就能让整个文件跳过后续全部判据 —— 与判据 3b
  // 「悬空 const 没人会去删」的立意直接矛盾)。现在逐个 executor 常量核储存键与调用点。
  const executorBindings = runtimeBindings(code, full, EXECUTOR_MODULE);
  const executorSites = executorBindings.has("createStableMutationExecutor")
    ? [...code.matchAll(/(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*createStableMutationExecutor\s*\(([^)]*)\)/g)]
    : [];
  const persistentStores = storeBindings.has("createPendingMutationStore")
    ? [...code.matchAll(/^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*createPendingMutationStore\s*(?:<[^>]*>)?\s*\(\s*\{\s*storageKey:\s*([^,}\n]+)/gm)]
        .filter(([, , key]) => nonEmptyStringLiteral(key.trim(), code)).map(([, name]) => name)
    : [];
  for (const [, ident, argsRaw] of executorSites) {
    storeIdents += 1;
    const storageArg = splitArgs(argsRaw)[1];
    if (!nonEmptyStringLiteral(storageArg, code) && !persistentStores.includes(storageArg)) {
      failures.push(`${rel} 的 ${ident} 调用 createStableMutationExecutor 时未传有效 storageKey 或持久化 store`
        + `(实参:${storageArg ?? "缺失"})→ 刷新后无法恢复命令号`);
    }
    if (!new RegExp(`\\b${ident.replace(/\$/g, "\\$")}\\s*\\(`).test(code)) {
      failures.push(`${rel} 的通用执行器 ${ident} 建了却从不调用 → 悬空 const 顶包,真实写路径已绕开幂等键`);
    }
  }
  const viaExecutor = executorSites.length > 0;

  if (!direct && !viaExecutor) {
    if (!importsStore) {
      failures.push(`${rel} 没有从共享 store(${SHARED_STORE})import create{PendingMutation,SlotAttempt}Store`
        + `(剥注释 + 解析真绑定后判定;别名 import / 同名本地桩 / import type / 同名文件都不算)`
        + ` → 幂等键回退成内存态,刷新即失效`);
    } else {
      failures.push(`${rel} 只 import 不调用 create{PendingMutation,SlotAttempt}Store → 等于没迁`);
    }
  }
  // 判据 3b(2026-08-05 补,P1「回退形态假绿」):逐标识符核**调用点**。
  //   槽位式(createSlotAttemptStore)契约 = resolve(取号/换号)+ forget(成功后收敛),二者缺一即红;
  //   命令号式(createPendingMutationStore)至少要有一次方法调用(纯悬空 const 即红)。
  // ponytail: resolve 出来的键是否真塞进了 Idempotency-Key 头,静态 regex 判不了 ——
  //           那半步靠评审;这里守「接线没被拆」。
  for (const [, ident] of code.matchAll(/(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*createSlotAttemptStore\s*\(/g)) {
    storeIdents += 1;
    const key = `${rel}#${ident}`;
    checkedStores.add(key);
    const wrapper = SLOT_WRAPPERS[key];
    if (wrapper && (!storeBindings.has("createSlotAttemptStore")
      || !new RegExp(`\\b${escapeRegex(ident)}\\s*=\\s*createSlotAttemptStore\\s*\\(\\s*(?:\\{[^{}]*\\}|\\w+)\\s*,\\s*${escapeRegex(wrapper.backing)}\\s*\\)`).test(code))) {
      failures.push(`${key} 未将 ${wrapper.backing} 交给共享槽位存储`);
    }
    const callCode = wrapper?.consumer
      ? exportedStoreCallCode(rel, ident, code, wrapper, "createSlotAttemptStore") : code;
    const bound = wrapper?.alias ?? ident;
    if (key === J3_COMPAT) {
      if (!hasCall(callCode, `${bound}.list`) || hasCall(callCode, `${bound}.resolve`)) {
        failures.push(`${key} 只用于查询、核实后清除旧记录；现行写入由 j-client 持有`);
      }
    } else if (!hasCall(callCode, `${bound}.resolve`)) {
      failures.push(`${rel} 的槽位存储 ${ident} 创建后没有任何 .resolve( 调用 → 命令号已回退成调用点现铸,悬空 const 掩护着假绿`);
    }
    if (!hasCall(callCode, `${bound}.forget`)) {
      failures.push(`${rel} 的槽位存储 ${ident} 没有任何 .forget( 调用 → 命令成功后永不收敛,下次会复用已被后端消费的旧号`);
    }
  }
  for (const [, ident] of code.matchAll(/(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*createPendingMutationStore\s*(?:<[^>]*>)?\s*\(/g)) {
    storeIdents += 1;
    const key = `${rel}#${ident}`;
    checkedStores.add(key);
    const binding = EXPORTED_PENDING_STORES[key];
    const callCode = binding ? exportedStoreCallCode(rel, ident, code, binding, "createPendingMutationStore") : code;
    const isRbac = rel === "lib/admin/a6a7-mutations.ts" && RBAC_STORES.includes(ident);
    const bound = binding?.alias ?? (isRbac ? "commands" : ident);
    if (binding) {
      if (!callCode) failures.push(`${rel} 的导出存储 ${ident} 缺少真实消费方的精确运行期绑定`);
      const receiver = binding.receiver;
      for (const method of binding.methods ?? ["remember", "forget", "isDurablyStored"]) {
        const viaReceiver = receiver?.selection.test(callCode)
          && new RegExp(`${receiver.pattern}\\.${method}\\s*\\(`).test(callCode);
        if (!hasCall(callCode, `${bound}.${method}`) && !viaReceiver) {
          failures.push(`${rel} 的导出存储 ${ident} 消费方缺少 .${method}( 调用`);
        }
      }
    }
    const h3Member = rel === "lib/admin/h-client.ts" && Object.entries(H3_STORES).find(([, store]) => store === ident)?.[0];
    if (h3Member) {
      // The adapter indexes this exact instance by command family and is checked below.
      if (!new RegExp(`\\bconst h3Stores\\s*=\\s*\\{[^}]*\\b${h3Member}:\\s*${ident}\\b`).test(code)) {
        failures.push(`${key} 未接入 H3 命令表的 ${h3Member} 槽位`);
      }
      if (h3Member === "config") continue; // The other instances also have direct callers.
    }
    const slotWrapper = Object.entries(SLOT_WRAPPERS).find(([wrapperKey, wrapper]) =>
      wrapperKey.startsWith(`${rel}#`) && wrapper.backing === ident);
    if (!binding && slotWrapper) continue; // Backing argument and resolve/forget checked on this wrapper above.
    const viaExecutor = persistentStores.includes(ident) && executorSites.some(([, , args]) => splitArgs(args)[1] === ident);
    const viaM5Hook = M5_STORES[rel] === ident;
    if (viaM5Hook) {
      if (!runtimeBindings(code, full, M5_HOOK).has("useM5ManagementCommand")
        || !new RegExp(`\\buseM5ManagementCommand\\s*\\(\\s*\\{\\s*store:\\s*${ident}\\b`).test(code)) {
        failures.push(`${key} 未交给 useM5ManagementCommand 的 store 实参`);
      }
    }
    // 🔴 必须**取号**(get / list),不是「调过任意一个方法」(2026-08-06 第四轮验收 P1-E)。
    //   只要求「有方法调用」时,把所有 .get( 删光、只留 remember/forget,门照样绿 ——
    //   而没有取号就等于每次提交现铸新号,整套持久化被一行改动废掉,零红灯。
    if (!hasCall(callCode, `${bound}.get`) && !hasCall(callCode, `${bound}.list`)) {
      failures.push(`${rel} 的命令号存储 ${ident} 没有任何 .get( / .list( 取号调用`
        + ` → 每次提交都现铸新号,持久化形同虚设(只写不读等于没迁)`);
    }
    if (!binding && !viaExecutor && !viaM5Hook && !hasCall(callCode, `${bound}.remember`) && !hasCall(callCode, `${bound}.forget`)) {
      failures.push(`${rel} 的命令号存储 ${ident} 既不 remember 也不 forget → 号永远不落库或永不收敛`);
    }
  }
}

for (const key of [
  ...Object.keys(EXPORTED_PENDING_STORES), ...Object.keys(SLOT_WRAPPERS), J3_COMPAT,
  ...Object.values(H3_STORES).map(ident => `lib/admin/h-client.ts#${ident}`),
  ...Object.entries(M5_STORES).map(([rel, ident]) => `${rel}#${ident}`),
  ...RBAC_STORES.map(ident => `lib/admin/a6a7-mutations.ts#${ident}`),
  "lib/admin/g3-client.ts#g3LegacyCommands",
  "lib/admin/app-updates-client.ts#versionWrites",
]) {
  if (!checkedStores.has(key)) failures.push(`${key} 已登记的命令存储没有真实构造`);
}

for (const [consumer, owner, calls] of DELEGATED_CALLS) {
  const code = readCode(consumer);
  const bindings = runtimeBindings(code, path.join(ROOT, consumer), owner);
  for (const name of new Set(calls.map(call => call.split(".")[0]))) {
    if (!bindings.has(name)) failures.push(`${consumer} 缺少来自 ${owner} 的运行期绑定 ${name}`);
  }
  requireCalls(consumer, code, calls, "命令入口");
}

const rbacOwner = "lib/admin/a6a7-mutations.ts";
const rbacCode = readCode(rbacOwner);
if (!/\bconst commands\s*=\s*domain === "a6"\s*\? a6Commands\s*:\s*a7Commands\b/.test(rbacCode)) {
  failures.push(`${rbacOwner} 未按 A6/A7 域选择对应的原命令存储`);
}
requireCalls(rbacOwner, rbacCode, ["commands.list", "commands.remember", "commands.isDurablyStored", "commands.forget"], "角色和菜单写入");

const e1Owner = `${VIEWS}/e-tabs/e1-state.ts`;
if (!/\(row\.fingerprint\.startsWith\("sku\|"\)\s*\? e1MonthlyCommands\s*:\s*e1Commands\)\.forget\(/.test(readCode(e1Owner))) {
  failures.push(`${e1Owner} 缺少按原记录来源清除 E1 命令的调用`);
}

const g2Exports = readCode("lib/admin/g2-client.ts").match(/export\s*\{([^}]+)\}\s*from\s*["']\.\/g2-exchange-command(?:\.ts)?["']/)?.[1];
const g2Bindings = new Set(g2Exports?.split(",").map(name => name.trim()));
for (const name of ["cancelG2ExchangeQueueOrder", "pendingG2QueueBatch", "processG2ExchangeQueue",
  "recoverG2ExchangeQueue", "updateG2ExchangeParam", "updateG2ExchangeSwapStatus"]) {
  if (!g2Bindings.has(name)) failures.push(`lib/admin/g2-client.ts 未继续从 G2 命令模块导出 ${name}`);
}

// S33 removed the B3 save-view action. The page still has a read-only export.
if (/\bsaveB3View\b/.test(readCode("app/_console/overview/funnel/page.tsx"))) {
  failures.push("app/_console/overview/funnel/page.tsx 重新引用了 S33 已退役的 saveB3View");
}

const h3Adapter = readCode("lib/admin/h-client.ts").split("export const h3CommandStorage = {")[1]?.split(/\n};/)[0] ?? "";
if (!/Object\.entries\(h3Stores\)\.flatMap\(\(\[store, commands\]\) => commands\.list\(/.test(h3Adapter)) {
  failures.push("lib/admin/h-client.ts H3 适配器缺少按动作族读取原记录");
}
requireCalls("lib/admin/h-client.ts", h3Adapter,
  ["h3Stores[store].remember", "h3Stores[store].isDurablyStored", "h3Stores[store].forget"], "H3 适配器");

const h4Owner = "lib/admin/h4-command-store.ts";
const h4Consumers = "lib/admin/h4-mutations.ts";
const h4OwnerCode = readCode(h4Owner);
const h4Entries = h4OwnerCode.split("export const h4CommandStores = {")[1]?.split(/\n};/)[0] ?? "";
for (const name of ["direct", "hi", "rule", "raffle", "delete"]) {
  if (!new RegExp(`\\b${name}:\\s*createPendingMutationStore<H4StoredCommand>\\s*\\(\\s*\\{\\s*storageKey:\\s*["'][^"']+["']`).test(h4Entries)) {
    failures.push(`${h4Owner} 的 H4 命令表缺少 ${name} 持久化实例`);
  } else storeIdents += 1;
}
const h4Code = readCode(h4Consumers);
if (!runtimeBindings(h4Code, path.join(ROOT, h4Consumers), h4Owner).has("h4CommandStores")
  || !/const storage = h4CommandStores\[r\.store\]/.test(h4Code)
  || !/Object\.entries\(h4CommandStores\)\.flatMap\(\(\[store, storage\]\) => storage\.list\(/.test(h4Code)) {
  failures.push(`${h4Consumers} 未通过 H4 命令表读回和定位原记录`);
}
requireCalls(h4Consumers, h4Code, ["storage.remember", "storage.isDurablyStored", "h4CommandStores[r.store].forget"], "H4 命令表");

requireCalls(EXECUTOR_MODULE, readCode(EXECUTOR_MODULE), ["pendingKeys.get", "pendingKeys.remember", "pendingKeys.forget"], "共享执行器");
const m5Code = readCode(M5_HOOK);
if (!/const\s*\{\s*store\s*\}\s*=\s*options\b/.test(m5Code)) {
  failures.push(`${M5_HOOK} 未使用调用方的 store 实参`);
}
requireCalls(M5_HOOK, m5Code, ["store.list", "store.remember", "store.isDurablyStored", "store.forget"], "M5 命令 hook");

// A3 stores the immutable request before the first POST and checks the same
// fingerprint/key before both the first send and replay. A mere method mention
// elsewhere (for example release cleanup) cannot satisfy this check.
const a3Code = readCode("lib/admin/app-updates-client.ts");
const a3Send = a3Code.split("export async function sendAppVersionWrite(")[1]?.split(/\nexport /)[0] ?? "";
const a3Post = a3Send.search(/await requestUpdates\(platform,\s*\{\s*action,\s*body\s*\}\)/);
const a3BeforePost = a3Post < 0 ? "" : a3Send.slice(0, a3Post);
const a3Remember = /if\s*\(!replaying\)\s*versionWrites\.remember\(fingerprint,\s*commandKey,\s*\{\s*platform,\s*action,\s*body,\s*publishesOnApproval,\s*targets\s*\}\);/.exec(a3BeforePost);
if (!a3Remember) failures.push("A3 lib/admin/app-updates-client.ts#sendAppVersionWrite 缺少首发 POST 前保存原命令的 versionWrites.remember 调用");
if (!/if\s*\(!versionWrites\.isDurablyStored\(fingerprint,\s*commandKey\)\)\s*\{\s*(?:if\s*\(!replaying\)\s*versionWrites\.forget\(fingerprint,\s*commandKey\);\s*)?throw\b/
  .test(a3BeforePost.slice(a3Remember ? a3Remember.index + a3Remember[0].length : 0))) {
  failures.push("A3 lib/admin/app-updates-client.ts#sendAppVersionWrite 缺少 POST 前拒绝未落盘原命令的 versionWrites.isDurablyStored 检查");
}
if (a3Post < 0 || !/await requestUpdates\(platform,\s*\{\s*action,\s*body\s*\}\);\s*versionWrites\.forget\(fingerprint,\s*commandKey\)/.test(a3Send)) {
  failures.push("A3 lib/admin/app-updates-client.ts#sendAppVersionWrite 缺少发送成功后清除同一原命令的调用");
}

// 判据 5:台账必须**盖住全部真实用店面**(2026-08-06 补,独立验收 P2「台账静默缩短」同族)。
//   判据 3 只保护「已登记的面」;一个文件迁了却没进 MIGRATED,就完全不受回归保护 ——
//   而少登记一条恰恰是最不起眼的退化方式(改名 / 新增面时忘了同步台账,没有任何门会响)。
//   ground truth 由扫描现场得出,不手抄第二份清单。
{
  const ledger = new Set(MIGRATED);
  const users = files
    .map((file) => path.relative(ROOT, file).split(path.sep).join("/"))
    .filter((rel) => rel !== SHARED_STORE && !ledger.has(rel))
    .filter((rel) => {
      const code = readCode(rel);
      const storeSide = runtimeBindings(code, path.join(ROOT, rel), SHARED_STORE);
      // 只认**建店**函数:模块还导出 clearPendingCommandRecords 之类的工具(auth-session 就只用它),
      // 那些文件自己不持有命令号,不该被要求进台账 —— 本轮红测实测抓到的误伤。
      return storeSide.has("createPendingMutationStore") || storeSide.has("createSlotAttemptStore")
        || runtimeBindings(code, path.join(ROOT, rel), EXECUTOR_MODULE).has("createStableMutationExecutor");
    });
  for (const rel of users) {
    failures.push(`${rel} 用了共享 store / 通用执行器却不在 MIGRATED 台账里 → 该面不受回归保护`
      + `,请在 scripts/pending-idempotency-key-sentinel.mjs 的 MIGRATED 里补一行`);
  }
}

// 判据 4:共享 store 必须真的落 sessionStorage 且带 TTL(防「迁了个空壳」)。
// 同样剥注释:store 头部注释里就写着 sessionStorage / TTL / 24h,读原文等于永远命中自己的文档。
const storeSrc = readCode(SHARED_STORE);
if (!storeSrc) failures.push(`共享 store 不存在:${SHARED_STORE}`);
else {
  // 🔴 必须钉**记录表**那次写入(带 storageKey),不能只看有没有 sessionStorage.setItem:
  //   模块里还有别的写入(身份归属标记),泛判据会被它顺带满足 —— 把记录写入整条删掉门也不红。
  //   2026-08-06 红测实测抓到:新增归属标记后 T5⑥ 当场从红变绿。
  if (!/sessionStorage\.setItem\(storageKey/.test(storeSrc)) {
    failures.push(`${SHARED_STORE} 没有按 storageKey 写 sessionStorage:命令号持久化是空壳`);
  }
  if (!/expiresAt\s*>\s*now/.test(storeSrc)) failures.push(`${SHARED_STORE} 缺少 TTL 过期判定:过期命令号会被无限复用`);
  // 槽位式尝试:输入指纹变了必须丢弃旧命令号。少了这步,运营改回原输入时会复用可能已被后端
  // 消费的号,把一次真实的新操作当成重复提交静默吞掉。
  if (!/export function createSlotAttemptStore/.test(storeSrc)) {
    failures.push(`${SHARED_STORE} 缺少 createSlotAttemptStore:槽位式调用方会各自复制一份比较逻辑`);
  }
  if (!/if \(saved\) store\.forget\(slot\)/.test(storeSrc)) {
    failures.push(`${SHARED_STORE} 的 createSlotAttemptStore 换指纹时没丢弃旧命令号:改回原输入会复用旧号被后端吞掉`);
  }
}

const debt = Object.values(KNOWN).filter((entry) => entry.verdict === "debt").length;
if (failures.length) {
  console.error("pending-idempotency-key sentinel FAIL");
  failures.forEach((line) => console.error(`  - ${line}`));
  process.exit(1);
}
if (storeIdents === 0) {
  console.error("pending-idempotency-key sentinel FAIL");
  console.error("  - 判据 3b 一个 store 标识符都没核到(MIGRATED 全走了别的形态?判据失效,不能当通过)");
  process.exit(1);
}
console.log(`pending-idempotency-key sentinel PASS `
  + `(扫描 ${files.length} 个文件 / 命中 ${hits.size} 处 / 台账 ${Object.keys(KNOWN).length} 条,其中待迁欠账 ${debt} 条 / `
  + `已迁 ${MIGRATED.length} 个文件,其中 ${storeIdents} 个 store 标识符逐个核过调用点)`);
