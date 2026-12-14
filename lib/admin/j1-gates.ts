/** 上线过渡期，四个读取入口都要求原五项齐全，只有礼品码开关可以整项缺席。 */
export const REQUIRED_GATE_KEYS = ["withdraw", "staking", "genesis", "exchange", "trial"] as const;
export const GIFT_CODE_GATE = {
  key: "gift_code",
  configKey: "killswitch.gift_code",
  name: "礼品码开关",
  amplifies: true,
  coveragePrecheckRequired: true,
  coverageImpactCategory: "immediate",
} as const;
export type J1GateKey = typeof REQUIRED_GATE_KEYS[number] | typeof GIFT_CODE_GATE.key;

export function hasCompleteGateKeys(keys: readonly string[]) {
  const actual = new Set(keys);
  return actual.size === keys.length
    && actual.size === REQUIRED_GATE_KEYS.length + Number(actual.has(GIFT_CODE_GATE.key))
    && REQUIRED_GATE_KEYS.every(key => actual.has(key));
}

export const J1_GATE_NAMES: Record<J1GateKey, string> = {
  withdraw: "提现开关", staking: "质押开关", genesis: "创世节点开关", exchange: "兑换开关", trial: "试用开关",
  [GIFT_CODE_GATE.key]: GIFT_CODE_GATE.name,
};
