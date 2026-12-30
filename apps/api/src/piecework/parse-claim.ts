/**
 * 把员工说的 / 打的一句话解析成认领条件，例如：
 * “黑色 S 码压烫全部”、“白色大号 压烫 二十件”、“black xl 压烫 12”
 */
export interface ParsedClaim {
  processId: number | null;
  colors: string[]; // 匹配到的系统颜色名（“灰色”可能对应多个）
  size: string | null;
  quantity: number | null; // null = 没说件数
  all: boolean; // 说了“全部 / 整批”
}

/** 中文颜色 → 系统里可能用的英文关键词 */
const COLOR_ALIASES: [string, string[]][] = [
  ['黑', ['black']], ['白', ['white']], ['红', ['red']], ['藏青', ['navy']], ['深蓝', ['navy']], ['海军蓝', ['navy']],
  ['浅蓝', ['light blue', 'sky']], ['天蓝', ['sky', 'light blue']], ['宝蓝', ['royal']], ['蓝', ['blue', 'navy', 'royal']],
  ['深灰', ['charcoal', 'dark grey', 'dark gray', 'dark heather']], ['灰', ['grey', 'gray', 'charcoal', 'ash']],
  ['粉', ['pink']], ['军绿', ['military', 'olive']], ['绿', ['green', 'olive', 'forest']], ['黄', ['yellow', 'gold', 'daisy']],
  ['紫', ['purple', 'violet']], ['橙', ['orange']], ['橘', ['orange']], ['棕', ['brown']], ['咖啡', ['brown', 'chocolate']],
  ['卡其', ['khaki', 'sand']], ['米', ['cream', 'natural', 'beige', 'sand']], ['酒红', ['maroon', 'burgundy']],
];
const SIZE_WORDS: [RegExp, string][] = [
  [/(加加大|特特大|双加大)[号码]?/, 'XXL'], [/(加大|特大)[号码]?/, 'XL'], [/(加小|特小)[号码]?/, 'XS'],
  [/小[号码]/, 'S'], [/中[号码]/, 'M'], [/大[号码]/, 'L'],
];

/** 2XL = XXL、3XL = XXXL，去空格统一大写 */
export function normSize(s: string) {
  const t = s.toUpperCase().replace(/\s/g, '');
  const m = /^(\d)XL$/.exec(t);
  return m && +m[1] >= 1 ? 'X'.repeat(+m[1]) + 'L' : t;
}

const DIGIT: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 俩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
/** 中文数字（到千位）：二十、一百二十、一百零五、一百二（=120） */
export function cnNumber(s: string): number {
  let total = 0, cur = 0, lastUnit = 1, zero = false;
  for (const ch of s) {
    const unit = { 十: 10, 百: 100, 千: 1000 }[ch];
    if (unit) { total += (cur || 1) * unit; cur = 0; lastUnit = unit; zero = false; }
    else { cur = DIGIT[ch]; if (ch === '零' || ch === '〇') zero = true; }
  }
  return total + (cur && lastUnit >= 100 && !zero ? (cur * lastUnit) / 10 : cur);
}

export function parseClaim(input: string, ctx: { processes: { id: number; name: string }[]; colors: string[]; sizes: string[] }): ParsedClaim {
  // 全角转半角、小写、去标点；逐项识别后挖掉，避免 “2XL” 的 2 被当成件数
  let text = input.normalize('NFKC').toLowerCase().replace(/[，。,.、!！?？;；:：]/g, ' ');
  const cut = (s: string) => { text = text.replace(s, ' '); };

  const process = [...ctx.processes].sort((a, b) => b.name.length - a.name.length).find((p) => text.includes(p.name.toLowerCase()));
  if (process) cut(process.name.toLowerCase());

  let colors: string[] = [];
  const direct = [...new Set(ctx.colors)].sort((a, b) => b.length - a.length).find((c) => text.includes(c.toLowerCase()));
  if (direct) {
    colors = [direct];
    cut(direct.toLowerCase());
  } else {
    const alias = [...COLOR_ALIASES].sort((a, b) => b[0].length - a[0].length).find(([zh]) => text.includes(zh));
    if (alias) {
      const uniq = [...new Set(ctx.colors)];
      colors = uniq.filter((c) => c.toLowerCase().includes(alias[0]) || alias[1].some((en) => c.toLowerCase().includes(en)));
      if (!colors.length) colors = [alias[0] + '色']; // 听懂了颜色但没有这种货：结果为空，而不是忽略颜色
      text = text.replace(new RegExp(alias[0] + '色?'), ' ');
    }
  }

  let size: string | null = null;
  const m = /(?<![a-z0-9])(\d\s?xl|x{0,5}\s?[sl]|m)(?![a-z])/.exec(text);
  if (m) {
    size = m[1];
    text = text.replace(new RegExp(m[0] + '\\s*[号码]?'), ' ');
  } else {
    const named = ctx.sizes.filter((s) => s.length > 1).sort((a, b) => b.length - a.length).find((s) => text.includes(s.toLowerCase()));
    if (named) { size = named; cut(named.toLowerCase()); }
    else for (const [re, s] of SIZE_WORDS) if (re.test(text)) { size = s; text = text.replace(re, ' '); break; }
  }
  if (size) {
    const n = normSize(size);
    size = ctx.sizes.find((s) => normSize(s) === n) ?? n;
  }

  const all = /全部|整批|所有|全都|都归我|都要|全归我|全要/.test(text);
  let quantity: number | null = null;
  if (!all) {
    const N = '(\\d+|[零〇一二两俩三四五六七八九十百千]+)';
    const q = new RegExp(N + '\\s*[件个條条]').exec(text) ?? /(\d+)/.exec(text) ?? new RegExp('([零〇一二两三四五六七八九十百千]*[十百千][零〇一二两三四五六七八九十百千]*)').exec(text);
    if (q) quantity = /^\d+$/.test(q[1]) ? +q[1] : cnNumber(q[1]);
    if (quantity === 0) quantity = null;
  }
  return { processId: process?.id ?? null, colors, size, quantity, all };
}
