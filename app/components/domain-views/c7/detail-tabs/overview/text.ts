/**
 * 概览页签和号码提醒自己的文字（画板 04 copy.md 原样；画板没写到的状态由 ui-c7detail 补，报告里逐条列出）。
 * 不进 c7-text.ts（共用件不改），impl-c7cmd 接结果时直接引用这里。
 */
import { toast } from "@/lib/store/ui";
import { permName } from "@/lib/admin/rbac-labels";
import type { RobotTag } from "@/lib/admin/robots-api";

export const C7_TAG_LABEL: Record<RobotTag, string> = { DEMO: "演示", TRAINING: "培训", TEST: "测试" };

export const C7_OVERVIEW_TEXT = {
  profile: "资料",
  changeAvatar: "更换头像",
  editProfile: "改资料",
  account: "账户操作",
  /** 只读角色没有按钮，右卡只看状态（TX-08）。 */
  accountReadOnly: "账户状态",
  accountExplain: "这里的操作一个人确认就立即生效，不用别人审批；换号不能撤销。",
  loginPassword: "登录密码",
  paymentPin: "支付密码",
  sessions: "App 和 H5 的登录",
  phone: "手机号",
  status: "状态",
  isSet: "已设置",
  none: "无",
  resetLogin: "重置登录密码",
  resetPin: "重置支付密码",
  kick: "踢下线",
  reassign: "换号",
  disable: "停用",
  enable: "恢复",
  enabled: "已启用",
  disabled: "已停用",
  robot: "机器人",
  /** 换号 */
  reassignImpact: "系统从 App 支持的 +84 号段里重新分配一个没人用的号码，旧号码作废，不能再登录；固定验证码不变。",
  reassignImpactNoNumber: "系统从 App 支持的 +84 号段里分配一个没人用的号码，分到后这个机器人就能用它登录；固定验证码不变。",
  assignedLater: "确认后由系统分配",
  reassignConfirm: "确认换号",
  /** 换号被拒：号段用完（ROBOT_PHONE_RANGE_EXHAUSTED，画板 04 ⑰）。 */
  rangeExhausted: { title: "没有换号", text: "号码池已用完，没分到新号码；有可用号码后再换号。", final: true },
  /** 改资料 */
  nickname: "昵称",
  nicknamePlaceholder: "App 里显示的名字",
  language: "语言",
  tags: "用途标签",
  remark: "备注",
  registeredAt: "注册时间",
  optional: "选填",
  save: "保存",
  profileConfirm: "确认保存",
  otherProfile: "其他资料",
  unchanged: "没有改",
  remarkOnly: "只改了备注，备注只给后台看，App 里不变。",
  registeredOnly: "只改了注册时间，App 里不变；发设备能回填的最早购买日期跟着变。",
  registeredNote: "注册时间还决定发设备能回填的最早购买日期。",
  /** 头像 */
  avatar: "头像",
  avatarNew: "新",
  avatarFile: "文件",
  avatarPick: "选择图片",
  avatarRepick: "重新选图",
  avatarRule: "PNG、JPEG 或 WebP，不超过 2 MB",
  avatarImpact: "App 里换成新头像。",
  avatarConfirm: "确认更换",
  /** 密码 */
  newLogin: "新登录密码",
  newLoginPlaceholder: "输入新登录密码",
  loginRule: "8–64 位，含字母和数字；不能有 6 个及以上连续相同的字符，不能是常见弱密码，不能含手机号",
  loginImpact: "旧密码立即失效；密码不进操作记录。",
  loginBlocked: "先填新登录密码",
  newPin: "新支付密码",
  newPinPlaceholder: "输入新支付密码",
  pinRule: "6 位数字，不能是 6 位相同或连续的数字",
  pinImpact: "旧支付密码立即失效；密码不进操作记录。",
  pinBlocked: "先填新支付密码",
  resetConfirm: "确认重置",
  /** 踢下线 */
  kickImpact: "App 和 H5 上的登录全部退出，要重新登录。",
  kickConfirm: "确认下线",
  /** 停用、恢复（画板 13 ①②，单个用 C7Confirm） */
  disableImpact: "停用后不能登录、设备不产生收益、不领奖励；恢复后继续，停用期间的收益和奖励不补发。",
  enableImpact: "恢复后能登录，设备从恢复那天起产生收益；停用期间的收益和奖励不补发。",
  disableConfirm: "确认停用",
  enableConfirm: "确认恢复",
  /** 号码提醒（画板 04 ⑩⑪⑭⑮⑱） */
  noticeChanged: "号码让给了真人用户，系统已给它换了新号码",
  noticeNoNumber: "号码让给了真人用户，号码池用完，没分到新号码",
  oldPhone: "原号码",
  newPhone: "新号码",
  changedAt: "更换时间",
  reclaimedAt: "收回时间",
  changedHint: "演示设备下次登录要用新号码，已登录的不受影响。",
  noNumberHint: "这个机器人现在不能登录；有可用号码后点「换号」。",
  noNumberHintReadOnly: `这个机器人现在不能登录；有可用号码后，由有「${permName("user_c7_write")}」权限的同事换号。`,
  noNumberHintLocked: "这个机器人现在不能登录；换号结果还没确认，先在上方查询原操作。",
  /** 待确认的不是换号、或者是旧数据时，按实际原因写（不说「换号结果」）。 */
  noNumberHintOtherLocked: "这个机器人现在不能登录；上一次操作的结果还没确认，确认后才能换号。",
  noNumberHintStale: "这个机器人现在不能登录；最新数据没读到，在上方重试成功后才能换号。",
  ack: "关闭提醒",
  ackUnknown: "没收到关闭结果，提醒先留着；请再点「关闭提醒」。",
  ackFailed: "提醒没有关掉，请再点「关闭提醒」。",
} as const;

/** 画板 04 ⑨：踢下线成功后的提示（impl-c7cmd 在读回 revokedSessions 后调）。 */
export function c7KickedToast(revokedSessions: number) {
  toast.success("已让它下线", revokedSessions > 0 ? `退出了 ${revokedSessions} 个登录` : "它本来就没有登录");
}

/** 画板 04 ⑬：关闭号码提醒成功（impl-c7cmd 在 ack 成功、reload 前调）。 */
export function c7NoticeAckedToast() {
  toast.success("已关闭号码提醒");
}
