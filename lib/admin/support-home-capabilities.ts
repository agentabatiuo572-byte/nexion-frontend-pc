export type SupportHomeCapability = "B310" | "B311" | "B312" | "B313" | "B314" | "B315" | "B316" | "B317";

// 当前 TEST 契约。能力协商交付后在这里换成明确的服务端信号；不探测旧接口，不按 HTTP 错误推断。
export const supportHomeCapabilities: Readonly<Record<SupportHomeCapability, "supported" | "unsupported">> = {
  B310: "unsupported", // 绑定来源和逐日新增
  B311: "unsupported", // 三个团队名单和设备列
  B312: "unsupported", // 可付款订单
  B313: "unsupported", // 业绩榜首充来源
  B314: "unsupported", // 兼任的本人统计
  B315: "unsupported", // 平台覆盖
  B316: "unsupported", // 近期团队统计和增长名单
  B317: "unsupported", // 无人接待路由组和严重超时筛选
};
