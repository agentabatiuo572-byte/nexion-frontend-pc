/**
 * 「设备」页签自己的文字（画板 07 copy.md 原样；画板没写到的状态由 ui-c7team 补，报告里逐条列出）。
 * 不进 c7-text.ts（共用件不改），impl-c7cmd 接结果时直接引用这里。
 */
export const C7_DEVICES_TEXT = {
  title: "设备",
  zoneSub: "购买日期为越南时间（UTC+7）",
  backfill: "补历史收益",
  grant: "发设备",
  colDevice: "设备",
  colType: "类型",
  colDate: "购买日期",
  colStatus: "状态",
  colDaily: "单台日收益",
  colTotal: "累计收益",
  colAction: "操作",
  editDaily: "改日收益",
  boxType: "算力盒",
  /** 补：phoneDevice 为 true 时的类型。 */
  phoneType: "手机",
  running: "运行中",
  inventory: "在库存",
  /** 补：退款后设备停用（PRD 第 4 节）。 */
  stopped: "已停用",
  dailyStopped: "这台设备已停用",
  slotLater: "进槽位后才产生",
  /** 补：空、读取失败、没有运行中的设备。 */
  empty: "还没有设备",
  emptyHint: "点「发设备」给它发一台。",
  loading: "正在加载…",
  readFailed: "设备列表加载失败",
  noRunning: "没有运行中的设备，不能补收益",
  listFailedBlock: "设备列表没读到，重试成功后才能补",
  listFailedDaily: "设备列表没读到，重试成功后才能改",
  /** 「重新确认」改单台日收益时设备已不在列表里。 */
  deviceMissing: "找不到这台设备，请刷新设备列表核对最新状态。",
  /** 发设备抽屉（画板 07 ①③） */
  slotsFull: (used: number, cap: number) => `活动槽位已满 ${used} / ${cap}，发的设备进库存。`,
  /** 补：还有空槽位但数量超出时。 */
  slotsPartial: (free: number, extra: number) => `活动槽位还空 ${free} 个，多出的 ${extra} 台进库存。`,
  product: "商品",
  productHelp: (price: string, usdt: string, uvt: string, phone: boolean) =>
    `售价 ${price} USDT · 默认单台日收益 ${usdt} USDT + ${uvt} UVT · ${phone ? "手机类" : "不是手机类"}`,
  productLoading: "正在加载商品…",
  productFailed: "商品没读到",
  productPick: "选择商品",
  quantity: "数量",
  unitTai: "台",
  quantityRange: "1–20 台",
  quantityError: "要填 1–20 的整数",
  date: "购买日期",
  dateHint: "业务日 · 越南时间（UTC+7）",
  dateRule: (from: string, to: string) => `可以回填；不能早于注册那天 ${from}，不能晚于今天 ${to}`,
  dateEmpty: "填购买日期",
  dateTooEarly: (from: string) => `不能早于注册那天 ${from}`,
  dateTooLate: (to: string) => `不能晚于今天 ${to}`,
  settle: "结算",
  settleUpline: "给上级结算",
  settleHelp: "按购买日期给它的上级结算团队购买奖励、团队平衡奖励、团队激励池和等级业绩；早于冷却期的直接解锁；已结的周期不重开",
  noSponsor: "它没有上级，没有可结算的对象",
  /** 发设备确认（画板 07 ②） */
  grantTitle: (nickname: string) => `给「${nickname}」发设备`,
  /** 补：发设备成功的轻提示（OP-81 立即生效；抽屉关了，提示留在页面上，ST-57）。 */
  grantDone: (quantity: number, product: string) => `已发 ${quantity} 台 ${product}`,
  grantImpactFull: "生成一笔后台发设备订单，不扣余额、不能退款；设备进库存。",
  /** 补：活动槽位没满时，设备先占空槽位。 */
  grantImpactSlots: "生成一笔后台发设备订单，不扣余额、不能退款；设备先占空的活动槽位，多的进库存。",
  robot: "机器人",
  orderAmount: "订单金额",
  orderAmountSub: (price: string, quantity: number) => `售价 ${price} × ${quantity}，不扣余额`,
  defaultDaily: "默认单台日收益",
  dateValue: (day: string) => `${day}（越南时间，UTC+7）`,
  settleYes: (sponsor: string) => `是，结算给 ${sponsor}`,
  /** 补：没勾、没有上级。 */
  settleNo: "否，不给上级结算",
  settleNone: "它没有上级",
  grantConfirm: "确认发设备",
  /** 补历史收益确认（画板 07 ④） */
  backfillTitle: (nickname: string) => `给「${nickname}」补历史收益`,
  backfillImpact: "从昨天往前补；已有收益的日期、购买前和停用期都跳过，也不推送；它上级的好友设备收益奖励一起补。",
  backfillDays: "补的业务日",
  backfillDaysValue: (days: string) => `${days} 天（越南时间，UTC+7）`,
  backfillRejected: (reason: string, days: number, creditedDays?: number) => {
    const line = `原因：${reason.replace(/[。！？]$/, "")}。`;
    if (creditedDays === 0) return `${line}这次没有入账。`;
    if (creditedDays === undefined) return `${line}已入账的部分以操作记录为准。`;
    return `${line}被拒前已补的日期会保留，不会重复补。再确认会按确认当天重新往前算 ${days} 天。`;
  },
  /** 补：直接被拒时框里错误的标题，按业务结果写（OP-90）；读到 creditedDays 为 0 时用「没有补历史收益」。 */
  backfillPartial: "只补了一部分",
  backfillRefused: "补历史收益被拒绝了",
  /** 补：被拒前已入账的部分（R8C2-04），下面是结果面板同一组 Fact 行。 */
  creditedPart: "已入账部分",
  backfillDevices: (running: number) => `${running} 台运行中`,
  daysField: "补多少天",
  unitDay: "天",
  daysRange: "1–90 天",
  daysError: "要填 1–90 的整数",
  backfillConfirm: "确认补收益",
  /** 补历史收益结果（画板 07 ⑤） */
  resultTitle: "补历史收益完成",
  resultNoPush: "没有推送给 App。",
  credited: "补了",
  skipped: "跳过",
  toBalance: "补到余额",
  toSponsor: "上级好友奖",
  referral: (usdt: string, uvt: string) => `${usdt} USDT · ${uvt} UVT（按冷却规则到账）`,
  /** 补：上级奖励两项都是 0。 */
  referralNone: "没有",
  gotIt: "知道了",
  /** 改单台日收益（画板 07 ⑥⑦） */
  dailyTitle: (device: string) => `改 ${device} 的日收益`,
  /** 补：改单台日收益成功的轻提示（OP-81，ST-57）。 */
  dailyDone: (device: string) => `已改 ${device} 的日收益`,
  dailyImpact: "从下一个业务日起按新值产生收益，已发的不变。",
  dailyUsdt: "日收益 USDT",
  dailyUvt: "日收益 UVT",
  dailyNow: (value: string, unit: string) => `现在 ${value} ${unit}；不能是负数`,
  /** 补：空或负数时顶替范围那一行（VS-103 错误里写全范围）。 */
  dailyError: (unit: string) => `要填 0 或更大的数（${unit}）`,
  dailySame: "和现在一样，没有要改的",
  dailyConfirm: "确认修改",
} as const;
