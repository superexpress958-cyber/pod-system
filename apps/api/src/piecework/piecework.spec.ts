import { cnNumber, parseClaim } from './parse-claim.js';
import { ruleOn, wageOf } from './wage.js';

const ctx = {
  processes: [{ id: 1, name: '打印' }, { id: 2, name: '压烫' }, { id: 3, name: '打包' }, { id: 4, name: '分拣' }],
  colors: ['White', 'Black', 'Navy', 'Sport Grey', 'Light Pink'],
  sizes: ['S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'One Size'],
};
const p = (t: string) => parseClaim(t, ctx);

describe('parseClaim', () => {
  it.each([
    ['黑色S码压烫全部', { processId: 2, colors: ['Black'], size: 'S', quantity: null, all: true }],
    ['今天我这边儿黑色 S 码属于我，选择压烫', { processId: 2, colors: ['Black'], size: 'S', quantity: null, all: false }],
    ['白色大号打包二十件', { processId: 3, colors: ['White'], size: 'L', quantity: 20 }],
    ['灰色2XL 压烫 15件', { processId: 2, colors: ['Sport Grey'], size: 'XXL', quantity: 15 }],
    ['藏青加大打印一百二十件', { processId: 1, colors: ['Navy'], size: 'XL', quantity: 120 }],
    ['light pink xxxl 打包 8', { processId: 3, colors: ['Light Pink'], size: 'XXXL', quantity: 8 }],
    ['红色 M 码分拣', { processId: 4, colors: ['红色'], size: 'M' }],
    ['黑色压烫', { processId: 2, colors: ['Black'], size: null, quantity: null }],
    ['紫色 M 压烫', { processId: 2, colors: ['紫色'], size: 'M' }], // 没有紫色的货：不能忽略颜色去匹配别的
  ])('%s', (text, want) => expect(p(text)).toMatchObject(want));
  it('中文数字', () => expect(['十', '十二', '二十', '一百零五', '一百二', '两百', '一千'].map(cnNumber)).toEqual([10, 12, 20, 105, 120, 200, 1000]));
});

describe('wageOf', () => {
  const rule = { basePrice: 0.5, tiers: [{ over: 1000, add: 0.1 }, { over: 2000, add: 0.25 }] };
  it('只有超出的部分涨价', () => {
    expect(wageOf(0, rule)).toBe(0);
    expect(wageOf(1000, rule)).toBe(500);
    expect(wageOf(1001, rule)).toBe(500.6);
    expect(wageOf(1200, rule)).toBe(620);
    expect(wageOf(2100, rule)).toBe(500 + 600 + 75);
  });
  it('没有分档、小数单价', () => expect(wageOf(3, { basePrice: 0.035, tiers: [] })).toBe(0.11));
  it('改价不影响以前的日子', () => {
    const rules = [{ effectiveFrom: '2026-12-10', n: 1 }, { effectiveFrom: '2026-12-20', n: 2 }];
    expect(['2026-12-01', '2026-12-19', '2026-12-20', '2026-12-31'].map((d) => ruleOn(rules, d)!.n)).toEqual([1, 1, 2, 2]);
  });
});
