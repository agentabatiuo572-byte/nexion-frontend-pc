export const GIFT_CODE_TRIAL = "GIFT_CODE_TRIAL";
export const GIFT_CODE_TRIAL_NAME = "礼品码试用";
export const GIFT_CODE_TRIAL_REASON = "礼品码试用设备到期自动收回";

export function isGiftCodeTrial(source: unknown) {
  return typeof source === "string" && source.trim().toUpperCase() === GIFT_CODE_TRIAL;
}
