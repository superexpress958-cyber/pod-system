/** 工价：基础单价 + 分档。当天同一工种超过 over 件的部分，每件在基础单价上加 add 元 */
export interface PriceTier { over: number; add: number }
export interface PriceRule { basePrice: number; tiers: PriceTier[] }

/**
 * 一个员工一天一个工种的工钱（元，四舍五入到分）。只有超出的那部分涨价，前面的不变。
 * 例：单价 0.5，满 1000 件后加 0.1，做 1200 件 = 1000×0.5 + 200×0.6 = 620
 */
export function wageOf(quantity: number, rule: PriceRule): number {
  const tiers = [...rule.tiers].sort((a, b) => a.over - b.over);
  // 用“万分之一元”的整数计算，避免浮点误差
  const unit = (n: number) => Math.round(n * 10000);
  let sum = 0;
  let start = 0;
  let add = 0;
  for (const t of [...tiers, { over: Infinity, add: 0 }]) {
    const end = Math.min(quantity, t.over);
    if (end > start) sum += (end - start) * unit(rule.basePrice + add);
    if (quantity <= t.over) break;
    start = t.over;
    add = t.add;
  }
  return Math.round(sum / 100) / 100;
}

/** 某天适用的工价：生效日期不晚于那天的最新一条；设置工价之前做的活用最早的一条 */
export function ruleOn<T extends { effectiveFrom: string }>(rules: T[], day: string): T | undefined {
  const sorted = [...rules].sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1));
  return sorted.filter((r) => r.effectiveFrom <= day).at(-1) ?? sorted[0];
}

export interface DoneWork { userId: number; processId: number; workDate: string | null; quantity: number }
export interface DayWage { userId: number; processId: number; day: string; quantity: number; rule: PriceRule | null; wage: number | null }
/** 按 员工 × 工种 × 天 汇总件数并各自算分档工钱；还没设工价的 wage 为 null */
export function dailyWages(done: DoneWork[], rules: (PriceRule & { processId: number; effectiveFrom: string })[]): DayWage[] {
  const map = new Map<string, DayWage>();
  for (const c of done) {
    const key = `${c.userId}|${c.processId}|${c.workDate}`;
    const d = map.get(key) ?? { userId: c.userId, processId: c.processId, day: c.workDate!, quantity: 0, rule: null, wage: null };
    d.quantity += c.quantity;
    map.set(key, d);
  }
  for (const d of map.values()) {
    const r = ruleOn(rules.filter((x) => x.processId === d.processId), d.day);
    if (r) {
      d.rule = { basePrice: r.basePrice, tiers: r.tiers };
      d.wage = wageOf(d.quantity, r);
    }
  }
  return [...map.values()];
}
export const sumMoney = (xs: (number | null)[]) => Math.round(xs.reduce<number>((a, x) => a + (x ?? 0), 0) * 100) / 100;
