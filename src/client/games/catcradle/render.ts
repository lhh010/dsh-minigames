/**
 * 翻花绳(catcradle)纯 Canvas 渲染层:画面左右各一只手(左边 AI 对手、右边玩家),中间是绳形——
 * 按当前形的 seed 画几何图案,每翻一次形变;轮到 AI 时它的手在动并逐个高亮动作,轮到玩家
 * 时高亮下一个要按的键。下方动作条 + 四个键帽。顶部 HUD(关卡 / 机会 / 形进度 / 目标形 /
 * 右锚得分)与右上角 60x24「说明」按钮。渲染末尾按显式阶段分支绘制遮罩,最后在最顶层
 * 绘制帮助面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  LEVEL_COUNT,
  MAX_LIVES,
  MOVE_NAMES,
  VIEW_H,
  VIEW_W,
  readPhase,
  type CatState,
  type Move,
  type Phase,
  type Shape,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
/** 绳形区。 */
export const STRING_RECT = { x: 16, y: 54, w: 608, h: 170 } as const
/** 动作序列条。 */
export const SEQ_RECT = { x: 16, y: 232, w: 608, h: 52 } as const
/** 按键帽行。 */
export const KEYS_RECT = { x: 16, y: 290, w: 608, h: 56 } as const
export const STATUS_RECT = { x: 16, y: 352, w: 608, h: 38 } as const
export const HELP_PANEL = { x: 70, y: 50, w: 500, h: 300 } as const

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface CatView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
}

/** 动作 → 键帽。 */
export const MOVE_KEYS: Record<Move, string> = { pick: 'J', drop: 'K', flip: 'L', twist: ';' }
export const KEY_SLOTS: Record<Move, { x: number, y: number, w: number, h: number }> = {
  pick: { x: KEYS_RECT.x + 60, y: KEYS_RECT.y + 8, w: 110, h: 40 },
  drop: { x: KEYS_RECT.x + 190, y: KEYS_RECT.y + 8, w: 110, h: 40 },
  flip: { x: KEYS_RECT.x + 320, y: KEYS_RECT.y + 8, w: 110, h: 40 },
  twist: { x: KEYS_RECT.x + 450, y: KEYS_RECT.y + 8, w: 110, h: 40 },
}

/** 键帽命中测试。 */
export function keyAt(x: number, y: number): Move | null {
  for (const m of ['pick', 'drop', 'flip', 'twist'] as Move[]) {
    const r = KEY_SLOTS[m]
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return m
  }
  return null
}

const HELP_LINES: readonly string[] = [
  '翻花绳 · 规则与技巧',
  '1. 你和左边的对手轮流翻绳:每次翻出一个新形状,翻到本关目标形(如渔网)过关,共 5 关。',
  '2. 轮到对手时它会演示翻法——动作条逐个高亮,记住顺序。',
  '3. 轮到你时照着按:J 取、K 放、L 翻、; 转。按对翻到下一形,按错回到本形开头并扣一机会。',
  '4. 机会 3 个,翻出一个新形回一个;机会用尽或回合超时绳子缠死。',
  '5. 越往后链更长、动作更多、你回合的时间更短——对手翻的时候就要记。',
  '6. 按键:J 取 · K 放 · L 翻 · ; 转 · P 暂停 · R 重开 · H 说明。',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: CatState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '机会', String(state.lives) + '/' + String(MAX_LIVES), 'left', state.lives <= 1 ? THEME.bad : THEME.text)
  hudPair(ctx, 250, y, '形状', (state.si + 1) + '/' + state.chain.length, 'left', THEME.good)
  hudPair(ctx, 380, y, '目标', state.chain[state.chain.length - 1]!.name, 'left', THEME.gold)
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

/** 由 seed 生成确定性的伪随机序列(绳形几何用)。 */
function seeded(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0
  return () => {
    a = (a + 0x9e3779f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 绳形:两手之间若干条贝塞尔弦,数量/弯曲由 shape.seed 与链位置决定,
 * 每翻一次形明显不同。
 */
function drawString(ctx: CanvasRenderingContext2D, state: CatState, view: CatView): void {
  drawCard(ctx, STRING_RECT, 12)
  const cx = STRING_RECT.x + STRING_RECT.w / 2
  const cy = STRING_RECT.y + STRING_RECT.h / 2
  const shape: Shape | undefined = state.chain[state.si]
  const r = seeded(shape?.seed ?? 0)
  // 双手:左 AI,右玩家。
  const aiActive = state.turn === 'ai'
  const meActive = state.turn === 'player'
  for (const [side, active, label] of [[-1, aiActive, '对手'], [1, meActive, '你']] as const) {
    const hx = cx + side * 250
    const wobble = active ? Math.sin(view.clockMs * 0.02 + side) * 3 : 0
    ctx.fillStyle = active ? '#f0c0a0' : '#c8a890'
    ctx.beginPath()
    ctx.arc(hx, cy + wobble, 18, 0, Math.PI * 2)
    ctx.fill()
    ctx.font = '600 12px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = active ? THEME.gold : THEME.textMuted
    ctx.fillText(label, hx, cy - 28)
  }
  // 弦:基础两条 + 由 seed 决定的 3-6 条交错弯。
  const nExtra = 3 + Math.floor(r() * 4)
  const amp = 40 + r() * 50
  const tilt = (r() - 0.5) * 0.6
  ctx.lineWidth = 2.5
  ctx.lineCap = 'round'
  ctx.strokeStyle = state.turn === 'cleared' ? THEME.gold : '#f0e0c0'
  const lx = cx - 250
  const rx = cx + 250
  ctx.beginPath()
  ctx.moveTo(lx, cy - 6)
  ctx.lineTo(rx, cy - 6 + tilt * 20)
  ctx.moveTo(lx, cy + 6)
  ctx.lineTo(rx, cy + 6 - tilt * 20)
  ctx.stroke()
  for (let k = 0; k < nExtra; k += 1) {
    const y0 = cy + (r() - 0.5) * 60
    const y1 = cy + (r() - 0.5) * 60
    const c1x = lx + 60 + r() * 120
    const c2x = rx - 60 - r() * 120
    const c1y = cy + (r() - 0.5) * 2 * amp
    const c2y = cy + (r() - 0.5) * 2 * amp
    ctx.beginPath()
    ctx.moveTo(lx, y0)
    ctx.bezierCurveTo(c1x, c1y, c2x, c2y, rx, y1)
    ctx.stroke()
  }
  ctx.lineWidth = 1
  ctx.lineCap = 'butt'
  if (state.turn === 'cleared') {
    const pulse = 0.25 + Math.sin(view.clockMs * 0.02) * 0.2
    ctx.strokeStyle = 'rgba(224,175,104,' + pulse.toFixed(2) + ')'
    ctx.lineWidth = 14
    ctx.beginPath()
    ctx.moveTo(lx, cy)
    ctx.lineTo(rx, cy)
    ctx.stroke()
    ctx.lineWidth = 1
  }
  // 当前形名。
  ctx.font = 'bold 18px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = state.turn === 'cleared' ? THEME.gold : THEME.text
  ctx.fillText(shape?.name ?? '', cx, STRING_RECT.y + 28)
}

/** 动作序列条:AI 演示高亮 / 玩家已完成绿 / 玩家下一个金脉冲。 */
function drawSequence(ctx: CanvasRenderingContext2D, state: CatState, view: CatView): void {
  drawCard(ctx, SEQ_RECT, 10)
  const target = state.chain[state.si + 1]
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText(state.turn === 'ai' ? '对手演示 →' : state.turn === 'player' ? '你来翻 →' : '过关!', SEQ_RECT.x + 12, SEQ_RECT.y + 17)
  if (target === undefined) return
  const n = target.moves.length
  const gap = 8
  const w = Math.min(52, (SEQ_RECT.w - 160 - gap * (n - 1)) / n)
  const x0 = SEQ_RECT.x + 130
  const y = SEQ_RECT.y + 10
  const h = SEQ_RECT.h - 20
  for (let i = 0; i < n; i += 1) {
    const m = target.moves[i]!
    const x = x0 + i * (w + gap)
    let fill = '#2a2a3a'
    let text: string = THEME.textMuted
    if (state.turn === 'ai') {
      if (i === state.demoI) { fill = accent(0); text = '#15151b' }
    } else if (state.turn === 'player') {
      if (i < state.done) { fill = THEME.good; text = '#15151b' }
      else if (i === state.done) {
        const pulse = 0.5 + Math.sin(view.clockMs * 0.015) * 0.3
        fill = 'rgba(224,175,104,' + pulse.toFixed(2) + ')'
        text = '#15151b'
      }
    } else {
      fill = THEME.gold
      text = '#15151b'
    }
    roundRectPath(ctx, x, y, w, h, 8)
    ctx.fillStyle = fill
    ctx.fill()
    ctx.strokeStyle = THEME.panelEdge
    ctx.stroke()
    ctx.font = '600 14px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = text
    ctx.fillText(MOVE_NAMES[m] + ' ' + MOVE_KEYS[m], x + w / 2, y + h / 2)
    ctx.textBaseline = 'alphabetic'
  }
}

/** 四个键帽(玩家回合高亮下一个)。 */
function drawKeys(ctx: CanvasRenderingContext2D, state: CatState): void {
  const next: Move | null = state.turn === 'player' ? state.chain[state.si + 1]?.moves[state.done] ?? null : null
  for (const m of ['pick', 'drop', 'flip', 'twist'] as Move[]) {
    const r = KEY_SLOTS[m]
    const active = m === next
    roundRectPath(ctx, r.x, r.y, r.w, r.h, 8)
    ctx.fillStyle = active ? 'rgba(224,175,104,0.25)' : '#1e1e2a'
    ctx.fill()
    ctx.strokeStyle = active ? THEME.gold : THEME.panelEdge
    ctx.lineWidth = active ? 2 : 1
    ctx.stroke()
    ctx.lineWidth = 1
    ctx.font = 'bold 16px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = active ? THEME.gold : THEME.text
    ctx.fillText(MOVE_KEYS[m], r.x + 24, r.y + r.h / 2)
    ctx.font = '500 13px system-ui, sans-serif'
    ctx.fillStyle = active ? THEME.text : THEME.textMuted
    ctx.fillText(MOVE_NAMES[m], r.x + 68, r.y + r.h / 2)
    ctx.textBaseline = 'alphabetic'
  }
}

/** 状态栏:提示 + 玩家回合倒计时条。 */
function drawStatus(ctx: CanvasRenderingContext2D, state: CatState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y1 = STATUS_RECT.y + 16
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('错') >= 0 || state.notice.indexOf('缠死') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.gold) : THEME.textMuted
  const tip = state.turn === 'ai' ? '看对手翻,记住顺序…' : state.turn === 'player' ? '照顺序按' : '翻到了!'
  ctx.fillText(state.noticeTimer > 0 ? state.notice : tip, STATUS_RECT.x + 14, y1 + 10, 380)
  if (state.turn === 'player') {
    const full = 12 - state.level
    const frac = Math.max(0, Math.min(1, state.clock / full))
    const bx = STATUS_RECT.x + STATUS_RECT.w - 14 - 160
    const by = STATUS_RECT.y + 10
    roundRectPath(ctx, bx, by, 160, 12, 6)
    ctx.fillStyle = '#12131c'
    ctx.fill()
    if (frac > 0.02) {
      roundRectPath(ctx, bx, by, Math.max(4, 160 * frac), 12, 6)
      ctx.fillStyle = frac < 0.3 ? THEME.bad : frac < 0.6 ? THEME.gold : THEME.good
      ctx.fill()
    }
    hudPair(ctx, STATUS_RECT.x + STATUS_RECT.w - 14, y1 + 22, '剩余', Math.ceil(state.clock) + 's', 'right', frac < 0.3 ? THEME.bad : THEME.text)
  }
}

function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = 'rgba(13,13,20,0.82)'
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  roundRectPath(ctx, HELP_PANEL.x, HELP_PANEL.y, HELP_PANEL.w, HELP_PANEL.h, 14)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText(HELP_LINES[0]!, VIEW_W / 2, HELP_PANEL.y + 32)
  ctx.textAlign = 'left'
  ctx.font = '500 15px system-ui, sans-serif'
  for (let i = 1; i < HELP_LINES.length; i += 1) {
    ctx.fillStyle = THEME.text
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 24, HELP_PANEL.y + 36 + i * 30, HELP_PANEL.w - 48)
  }
}

function drawHelpButton(ctx: CanvasRenderingContext2D, helpOpen: boolean): void {
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = helpOpen ? accent(0) : THEME.panel
  ctx.fill()
  ctx.strokeStyle = helpOpen ? THEME.text : THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = helpOpen ? '#15151b' : THEME.text
  ctx.fillText(helpOpen ? '收起' : '说明', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + HELP_RECT.h / 2)
  ctx.textBaseline = 'alphabetic'
}

export function helpButtonHit(x: number, y: number): boolean {
  return x >= HELP_RECT.x && x <= HELP_RECT.x + HELP_RECT.w && y >= HELP_RECT.y && y <= HELP_RECT.y + HELP_RECT.h
}

export function resolveRenderPhase(state: CatState, view: CatView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染翻花绳完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export function renderCat(ctx: CanvasRenderingContext2D, state: CatState, view: CatView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawString(ctx, state, view)
  drawSequence(ctx, state, view)
  drawKeys(ctx, state)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '绳上生花 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, state.lives <= 0 ? '绳子缠死了' : '时间到——绳子缠死了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
