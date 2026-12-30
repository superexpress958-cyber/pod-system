<script setup lang="ts">
/** 员工认领：说 / 打一句话，或直接点选；做完点“完成确认”计入当天；能看自己的历史、单价和应得工钱 */
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'
import { fmtTime, dollar, priceText, ymd } from '../../utils/format'

const auth = useAuth()
const canClaim = computed(() => auth.can('work-claim:manage'))
const tab = ref('claim')

// ---------- 可认领的活 ----------
const PROCESS_KEY = 'pod_work_process'
const processes = ref<any[]>([])
const processId = ref<number>()
const processName = computed(() => processes.value.find((p) => p.id === processId.value)?.name ?? '')
const groups = ref<any[]>([])
const loading = ref(false)
const color = ref('')
const size = ref('')
const colors = computed(() => [...new Set(groups.value.map((g) => g.colorName))])
const sizes = computed(() => [...new Set(groups.value.map((g) => g.sizeName))])
/** 语音 / 文字匹配出的结果；为空时显示点选列表 */
const matched = ref<{ text: string; rows: any[]; quantity: number | null } | null>(null)
const rows = computed(() => matched.value?.rows ?? groups.value.filter((g) => (!color.value || g.colorName === color.value) && (!size.value || g.sizeName === size.value)))

let seq = 0
async function loadGroups() {
  if (!processId.value) return
  const n = ++seq
  loading.value = true
  try {
    const r: any = await api.get('/piecework/available', { params: { processId: processId.value } })
    if (n === seq) groups.value = r
  } finally {
    if (n === seq) loading.value = false
  }
}
function pickProcess(id: number) {
  processId.value = id
  localStorage.setItem(PROCESS_KEY, String(id))
  matched.value = null
  color.value = size.value = ''
  loadGroups()
}

// ---------- 语音 / 文字 ----------
const text = ref('')
const parsing = ref(false)
async function submitText() {
  if (!text.value.trim() || parsing.value) return
  parsing.value = true
  try {
    const r: any = await api.post('/piecework/parse', { text: text.value })
    if (!r.processId) return ElMessage.warning('没听出是哪个工种，请带上工种再说一次，例如“黑色 S 码压烫”')
    if (!r.colors.length && !r.size) return ElMessage.warning('没听出颜色和尺码，请再说一次，例如“黑色 S 码压烫”')
    if (r.processId !== processId.value) pickProcess(r.processId)
    matched.value = { text: text.value, rows: r.matches, quantity: r.quantity }
    if (r.matches.length === 1) openClaim(r.matches[0], r.quantity)
  } finally {
    parsing.value = false
  }
}
// 网页麦克风只在 https（或本机）下可用；不可用时提示用手机键盘自带的语音输入
const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition
const micOk = window.isSecureContext && !!Recognition
const listening = ref(false)
let rec: any = null
function toggleMic() {
  if (listening.value) return rec?.stop()
  rec = new Recognition()
  rec.lang = 'zh-CN'
  rec.interimResults = true
  rec.onresult = (e: any) => { text.value = [...e.results].map((r: any) => r[0].transcript).join('') }
  rec.onerror = (e: any) => { if (e.error !== 'aborted' && e.error !== 'no-speech') ElMessage.error('语音没有识别成功，请改用键盘输入') }
  rec.onend = () => { listening.value = false; submitText() }
  listening.value = true
  rec.start()
}
onUnmounted(() => { if (rec) { rec.onend = null; rec.abort() } })

// ---------- 认领 ----------
const dlg = reactive({ visible: false, g: null as any, whole: true, quantity: 1, saving: false })
function openClaim(g: any, quantity?: number | null) {
  if (!canClaim.value) return
  Object.assign(dlg, { visible: true, g, whole: !quantity, quantity: Math.min(quantity || g.remaining, g.remaining), saving: false })
  if (quantity && quantity > g.remaining) ElMessage.warning(`只剩 ${g.remaining} 件可以认领`)
}
async function claim() {
  const g = dlg.g
  dlg.saving = true
  try {
    const r: any = await api.post('/piecework/claims', {
      processId: processId.value, planId: g.planId, templateId: g.templateId, colorName: g.colorName, sizeName: g.sizeName,
      ...(dlg.whole ? {} : { quantity: dlg.quantity }),
    })
    ElMessage.success(`已认领 ${r.quantity} 件，做完记得点“完成确认”`)
    dlg.visible = false
    matched.value = null
    text.value = ''
    loadMine()
  } finally {
    dlg.saving = false
    loadGroups() // 被别人抢先时也刷新成最新的剩余件数
  }
}

// ---------- 我的 ----------
const mine = ref<any>(null)
async function loadMine() { mine.value = await api.get('/piecework/mine') }
const desc = (c: any) => `${c.colorName} ${c.sizeName} · ${c.process.name}`
const busy = ref(0)
async function complete(c: any) {
  await ElMessageBox.confirm(`${desc(c)}，${c.quantity} 件全部做完了？确认后计入今天的件数。`, '完成确认', { confirmButtonText: '做完了', cancelButtonText: '还没有' })
  busy.value = c.id
  try {
    await api.post(`/piecework/claims/${c.id}/complete`)
    ElMessage.success(`已计入今天的${c.process.name}：${c.quantity} 件`)
  } finally {
    busy.value = 0
    loadMine()
  }
}
async function release(c: any) {
  const { value } = await ElMessageBox.prompt(`退回没做的件，别人就可以认领。共 ${c.quantity} 件，要退回几件？`, '退回', {
    inputValue: String(c.quantity), inputType: 'number', confirmButtonText: '退回', cancelButtonText: '取消',
    inputValidator: (v) => (/^\d+$/.test(v) && +v >= 1 && +v <= c.quantity) || `请填 1 到 ${c.quantity}`,
  })
  try {
    await api.post(`/piecework/claims/${c.id}/release`, { quantity: +value })
    ElMessage.success(`已退回 ${value} 件`)
  } finally {
    loadMine()
    loadGroups()
  }
}

// ---------- 历史和工钱 ----------
const monthStart = () => { const d = new Date(); return ymd(new Date(d.getFullYear(), d.getMonth(), 1)) }
const range = ref<[string, string]>([monthStart(), ymd()])
const history = ref<any>(null)
async function loadHistory() {
  if (!range.value) return
  history.value = await api.get('/piecework/mine', { params: { from: range.value[0], to: range.value[1] } })
}
function quick(kind: 'today' | 'week' | 'month') {
  const d = new Date()
  const start = kind === 'today' ? ymd(d) : kind === 'month' ? monthStart() : ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)))
  range.value = [start, ymd(d)]
}
watch(range, loadHistory)
watch(tab, (t) => (t === 'history' ? loadHistory() : t === 'mine' ? loadMine() : loadGroups()))

let timer = 0
onMounted(async () => {
  loadMine()
  processes.value = await api.get('/piecework/processes', { params: { enabled: 'true' } })
  const saved = +(localStorage.getItem(PROCESS_KEY) || 0)
  processId.value = processes.value.find((p) => p.id === saved)?.id ?? processes.value[0]?.id
  loadGroups()
  // 每 20 秒刷新剩余件数，避免看到已经被别人认领的活
  timer = window.setInterval(() => { if (tab.value === 'claim' && !document.hidden && !dlg.visible && !matched.value) loadGroups() }, 20000)
})
onUnmounted(() => clearInterval(timer))
</script>

<template>
  <div class="page work">
    <div v-if="mine" class="today">
      <div><div class="big">{{ mine.quantity }}</div>今天完成（件）</div>
      <div><div class="big">{{ mine.unpriced && !mine.wage ? '—' : dollar(mine.wage) }}</div>今天工钱</div>
      <div><div class="big">{{ mine.pending.reduce((n: number, c: any) => n + c.quantity, 0) }}</div>未完成（件）</div>
    </div>

    <el-tabs v-model="tab" class="card">
      <el-tab-pane label="认领" name="claim">
        <div v-if="canClaim" class="say">
          <el-input v-model="text" size="large" clearable placeholder="说或打：黑色 S 码压烫 全部" @keyup.enter="submitText" @clear="matched = null" />
          <el-button v-if="micOk" size="large" :type="listening ? 'danger' : 'default'" @click="toggleMic">{{ listening ? '停止' : '语音' }}</el-button>
          <el-button size="large" type="primary" :loading="parsing" @click="submitText">查找</el-button>
        </div>
        <div v-if="canClaim && !micOk" class="muted">想用语音：点上面的输入框，再点手机键盘上的麦克风说话。</div>

        <div class="label">工种</div>
        <div class="chips"><el-button v-for="p in processes" :key="p.id" size="large" :type="p.id === processId ? 'primary' : 'default'" @click="pickProcess(p.id)">{{ p.name }}</el-button></div>

        <div v-if="matched" class="matched">
          <span>“{{ matched.text }}”找到 {{ matched.rows.length }} 批</span>
          <el-button link type="primary" @click="matched = null; loadGroups()">看全部</el-button>
        </div>
        <template v-else-if="groups.length">
          <div class="label">颜色</div>
          <div class="chips"><el-button v-for="c in colors" :key="c" :type="c === color ? 'primary' : 'default'" @click="color = color === c ? '' : c">{{ c }}</el-button></div>
          <div class="label">尺码</div>
          <div class="chips"><el-button v-for="s in sizes" :key="s" :type="s === size ? 'primary' : 'default'" @click="size = size === s ? '' : s">{{ s }}</el-button></div>
        </template>

        <div v-loading="loading && !groups.length" style="min-height: 80px">
          <el-empty v-if="!loading && !rows.length" :image-size="70" :description="matched ? '没有可以认领的，可能已被认领完或还没排产' : `现在没有要${processName}的活`" />
          <div v-for="g in rows" :key="`${g.planId}-${g.templateId}-${g.colorName}-${g.sizeName}`" class="job" :class="{ taken: !g.remaining }">
            <img v-if="g.previewUrl" :src="g.previewUrl" alt="" />
            <div class="info">
              <b>{{ g.colorName }} {{ g.sizeName }}</b>
              <div class="muted">{{ g.productName }} · {{ g.planName }}</div>
              <div v-if="g.holders.length" class="muted">
                <span v-for="(h, i) in g.holders" :key="i">{{ i ? '，' : '' }}{{ h.name }} {{ h.done ? '已完成' : '已认领' }} {{ h.quantity }} 件</span>
              </div>
            </div>
            <div class="act">
              <div>剩 <b>{{ g.remaining }}</b> / {{ g.total }}</div>
              <el-button v-if="canClaim" type="primary" :disabled="!g.remaining" @click="openClaim(g, matched?.quantity)">{{ g.remaining ? '认领' : '已领完' }}</el-button>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane :label="`未完成${mine?.pending.length ? ` (${mine.pending.length})` : ''}`" name="mine">
        <el-empty v-if="!mine?.pending.length" :image-size="70" description="没有未完成的活" />
        <div v-for="c in mine?.pending" :key="c.id" class="job">
          <div class="info">
            <b>{{ desc(c) }}</b>
            <div class="muted">{{ c.productName }} · {{ c.planName }}</div>
            <div class="muted">{{ fmtTime(c.claimedAt) }} 认领</div>
          </div>
          <div class="act">
            <div><b>{{ c.quantity }}</b> 件</div>
            <div v-if="canClaim" class="btns">
              <el-button @click="release(c)">退回</el-button>
              <el-button type="success" :loading="busy === c.id" @click="complete(c)">完成确认</el-button>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="历史和工钱" name="history">
        <div class="chips">
          <el-button @click="quick('today')">今天</el-button><el-button @click="quick('week')">本周</el-button><el-button @click="quick('month')">本月</el-button>
        </div>
        <el-date-picker v-model="range" type="daterange" value-format="YYYY-MM-DD" :clearable="false" unlink-panels style="width: 100%; max-width: 320px; margin: 8px 0" />
        <template v-if="history">
          <div class="sum">完成 <b>{{ history.quantity }}</b> 件，应得 <b>{{ dollar(history.wage) }}</b></div>
          <el-alert v-if="history.unpriced" type="warning" :closable="false" title="有的工种还没设工价，这部分没有算进应得金额。" style="margin-bottom: 8px" />
          <div class="label">现在的工价（按当天同一工种的件数算）</div>
          <div v-for="p in history.prices" :key="p.processId" class="muted">{{ p.name }}：{{ priceText(p.rule) }}</div>
          <div class="label">每天</div>
          <el-empty v-if="!history.days.length" :image-size="60" description="这段时间没有完成的活" />
          <div v-for="d in history.days" :key="d.day + d.processId" class="line">
            <div>{{ d.day }} · {{ d.processName }}<div class="muted">{{ priceText(d.rule) }}</div></div>
            <div class="right">{{ d.quantity }} 件<div><b>{{ dollar(d.wage) }}</b></div></div>
          </div>
          <template v-if="history.done.length">
            <div class="label">明细</div>
            <div v-for="c in history.done" :key="c.id" class="line">
              <div>{{ desc(c) }}<div class="muted">{{ c.productName }} · {{ fmtTime(c.doneAt) }} 完成</div></div>
              <div class="right">{{ c.quantity }} 件</div>
            </div>
          </template>
        </template>
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="dlg.visible" title="认领" width="min(420px, 94vw)">
      <template v-if="dlg.g">
        <p class="what">{{ dlg.g.colorName }} {{ dlg.g.sizeName }} · {{ processName }}</p>
        <p class="muted">{{ dlg.g.productName }} · {{ dlg.g.planName }}</p>
        <el-radio-group v-model="dlg.whole" size="large">
          <el-radio-button :value="true">整批 {{ dlg.g.remaining }} 件</el-radio-button>
          <el-radio-button :value="false">填件数</el-radio-button>
        </el-radio-group>
        <div v-if="!dlg.whole" style="margin-top: 12px"><el-input-number v-model="dlg.quantity" size="large" :min="1" :max="dlg.g.remaining" :precision="0" /> 件</div>
      </template>
      <template #footer>
        <el-button size="large" @click="dlg.visible = false">取消</el-button>
        <el-button size="large" type="primary" :loading="dlg.saving" @click="claim">认领 {{ dlg.whole ? dlg.g?.remaining : dlg.quantity }} 件</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.work { max-width: 760px; margin: 0 auto; }
.today { display: flex; background: #fff; border-radius: 8px; margin-bottom: 12px; padding: 12px 0; text-align: center; color: #606266; font-size: 13px; }
.today > div { flex: 1; }
.big { font-size: 26px; font-weight: 600; color: #303133; }
.say { display: flex; gap: 8px; margin-bottom: 6px; }
.say .el-button { margin: 0; }
.label { margin: 14px 0 6px; font-weight: 600; font-size: 14px; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chips .el-button { margin: 0; }
.matched { display: flex; justify-content: space-between; margin: 14px 0 4px; }
.job { display: flex; align-items: center; gap: 12px; border: 1px solid #ebeef5; border-radius: 8px; padding: 12px; margin-top: 10px; }
.job img { width: 48px; height: 48px; object-fit: contain; }
.job.taken { opacity: 0.6; }
.info { flex: 1; min-width: 0; line-height: 1.6; }
.act { text-align: right; line-height: 2; white-space: nowrap; }
.muted { color: #909399; font-size: 12px; }
.sum { font-size: 18px; margin: 8px 0; }
.line { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid #f0f2f5; font-size: 14px; }
.right { text-align: right; white-space: nowrap; }
.what { font-size: 20px; font-weight: 600; margin: 0; }
</style>
