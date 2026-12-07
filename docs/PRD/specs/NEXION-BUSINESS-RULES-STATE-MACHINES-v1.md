# Nexion 业务规则与状态机总表 v1.0

> **精简摘要（2026-12-06）**：原文档 619 行（38.6 KB），完整原文归档于 git `d6f83665b`（`git show d6f83665b:docs/PRD/specs/NEXION-BUSINESS-RULES-STATE-MACHINES-v1.md`）。

> **现行裁决(2026-08-07)**:全项目已取消 KYC、钱包配对、C4 与 K5；本文相关旧字段、门禁、用例、权限或流程仅保留为历史基线，不得作为现行实现、运营或验收依据。
> 状态：Baseline Draft（可作为权限矩阵与验收用例的输入，不代表所有待决项已定版）
>
> 编制日期：2026-08-04

## 原文目录索引（详见 git 归档）

- 1. CAPABILITY：这份文档解决什么问题
- 2. 证据等级与裁决规则
- 2.1 规则标签
- 2.2 真源优先级
- 3. CONSTRAINTS：全局业务不变量
- 3.1 状态与数据权威
- 3.2 写操作与并发
- 3.3 资金与不可变记录
- 3.4 配置与生效边界
- 4. IMPLEMENTATION CONTRACT：通用命令闭环
- 4.1 通用异常恢复表
- 5. 当前模块覆盖与状态机总索引
- 5.1 75 个现行模块覆盖
- 5.2 状态机索引
- 6. 关键状态机详表
- 6.1 SM-D01 VietQR 支付意图与对账
- 6.2 SM-D02 提现
- 6.3 SM-E01 SKU
- 6.4 SM-E03 订单
- 6.5 SM-C02 资产调整单
- 6.6 SM-C03 KYC 审核
- 6.7 SM-F01 V 等级
- 6.8 SM-F02 佣金事件与用户佣金处置
- 6.9 SM-G01 质押与回购仓位
- 6.10 SM-H01 Trial
- *（其余 24 节见 `git show d6f83665b:docs/PRD/specs/NEXION-BUSINESS-RULES-STATE-MACHINES-v1.md`）*
