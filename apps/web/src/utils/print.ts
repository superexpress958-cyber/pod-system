/** 打印：生产标签（条码）、拣货单、面单。新开一个窗口写入 HTML 后调用打印。 */
import JsBarcode from 'jsbarcode'

const esc = (s: any) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function barcodeSvg(code: string, height = 40) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  JsBarcode(svg, code, { format: 'CODE128', height, width: 1.6, fontSize: 12, margin: 2 })
  return svg.outerHTML
}

function openPrint(title: string, css: string, body: string) {
  const w = window.open('', '_blank')
  if (!w) return alert('浏览器拦截了弹出窗口，请允许本站弹窗后再打印')
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;margin:0}
    @media print{.noprint{display:none}}
    .noprint{padding:8px;background:#f5f5f5}
    ${css}</style></head><body><div class="noprint"><button onclick="print()">打印</button></div>${body}</body></html>`)
  w.document.close()
  setTimeout(() => w.print(), 300)
}

/** 生产标签：每件一张，60×40mm */
export function printLabels(items: any[], planName = '') {
  const body = items
    .map((i) => `<div class="label">
      <div class="row"><b>${esc(i.orderItem.sku)}</b><span>${i.isReplenish ? '【补】' : ''}${esc(planName)}</span></div>
      <div class="row small">${esc(i.orderItem.productName)} · ${esc(i.orderItem.colorName)} / ${esc(i.orderItem.sizeName)}</div>
      ${barcodeSvg(i.barcode)}
      <div class="row small"><span>${esc(i.order.orderNo)}</span><span>${esc(i.order.country)}</span></div>
    </div>`)
    .join('')
  openPrint('生产标签', `.label{width:60mm;height:40mm;box-sizing:border-box;padding:2mm;page-break-after:always;overflow:hidden;font-size:11px}
    .label svg{display:block;margin:1mm auto;max-width:56mm}.row{display:flex;justify-content:space-between;gap:4px}.row span{font-size:9px;white-space:nowrap}.small{font-size:10px;color:#333}
    @page{size:60mm 40mm;margin:0}`, body)
}

/** 拣货单：按 SKU 汇总空白衣数量 */
export function printPickList(plan: any, items: any[]) {
  const map = new Map<string, { name: string; color: string; size: string; qty: number }>()
  for (const i of items.filter((x) => x.status === 'IN_PLAN')) {
    const k = `${i.orderItem.productName}|${i.orderItem.colorName}|${i.orderItem.sizeName}`
    const e = map.get(k) ?? { name: i.orderItem.productName, color: i.orderItem.colorName, size: i.orderItem.sizeName, qty: 0 }
    e.qty++
    map.set(k, e)
  }
  const rows = [...map.values()].sort((a, b) => (a.name + a.color + a.size).localeCompare(b.name + b.color + b.size))
  const body = `<div style="padding:10mm"><h2>拣货单 ${esc(plan.name)}</h2><p>批次号：${esc(plan.batchNo)}　共 ${rows.reduce((s, r) => s + r.qty, 0)} 件　打印时间：${new Date().toLocaleString('zh-CN', { hour12: false })}</p>
    <table><tr><th>#</th><th>产品</th><th>颜色</th><th>尺码</th><th>数量</th><th>已拣</th></tr>
    ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${esc(r.color)}</td><td>${esc(r.size)}</td><td>${r.qty}</td><td></td></tr>`).join('')}</table></div>`
  openPrint('拣货单', 'table{border-collapse:collapse;width:100%}td,th{border:1px solid #333;padding:4px 8px;text-align:left}', body)
}

/** 发货面单（简易，100×150mm）；接入物流商后换成物流商面单 */
export function printShippingLabel(order: any) {
  const pieces = (order.produceItems ?? []).filter((i: any) => i.status !== 'CANCELLED').length
  const body = `<div class="lbl">
    <div class="big">${esc(order.logisticsChannel || '自发货')}</div>
    <div class="to"><b>TO:</b> ${esc(order.recipient)} ${esc(order.phone ?? '')}<br>${esc(order.address1)} ${esc(order.address2 ?? '')}<br>
      ${esc(order.city)}, ${esc(order.state ?? '')} ${esc(order.postcode ?? '')}<br><b>${esc(order.country)}</b></div>
    ${barcodeSvg(order.trackingNo || order.orderNo, 60)}
    <div>订单：${esc(order.orderNo)}　件数：${pieces}</div>
    <div class="small">${(order.items ?? []).map((i: any) => `${esc(i.sku)} ×${i.quantity}`).join('<br>')}</div>
  </div>`
  openPrint('面单', `.lbl{width:100mm;height:150mm;box-sizing:border-box;padding:4mm;font-size:13px}.big{font-size:22px;font-weight:700;border-bottom:2px solid #000;margin-bottom:3mm}
    .to{font-size:15px;line-height:1.5;margin-bottom:3mm}.lbl svg{max-width:92mm}.small{font-size:11px;margin-top:2mm}@page{size:100mm 150mm;margin:0}`, body)
}

/** 扫码提示音：成功短高音，失败低音 */
export function beep(ok: boolean) {
  try {
    const ctx = new AudioContext()
    const o = ctx.createOscillator()
    o.frequency.value = ok ? 1200 : 300
    o.connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + (ok ? 0.12 : 0.4))
  } catch { /* 无声也没关系 */ }
}
