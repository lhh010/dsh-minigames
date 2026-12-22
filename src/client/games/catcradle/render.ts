/**
 * 翻花绳(catcradle)纯 Canvas 渲染层:中央是绳形(按当前花式与进度逐步变化,完成时金光),
 * 下方是动作序列条(示范中逐个高亮、玩家阶段已完成的变绿、下一个待按的金色脉冲),四个
 * 按键帽。顶部 HUD(关卡 / 命 / 花式进度 / 右锚得分)与右上角 60x24「说明」按钮。渲染末尾
 * 按显式阶段分支(playing / paused / win / over)绘制遮罩,最后在最顶层绘制帮助面板与按钮。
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
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
/** 绳形区。 */
export const STRING_RECT = { x: 16, y: 54, w: 608, h: 180 } as const
/** 动作序列条。 */
export const SEQ_RECT = { x: 16, y: 242, w: 608, h: 52 } as const
/** 按键帽行。 */
export const KEYS_RECT = { x: 16, y: 300, w: 608, h: 56 } as const
export const STATUS_RECT = { x: 16, y: 362, w: 608, h: 28 } as const
export const HELP_PANEL = { x: 70, y: 50, w: 500, h: 300 } as const

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface CatView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
}

/** 动作 → 键帽(显示用)。 */
export const MOVE_KEYS: Record<Move, string> = { pick: 'J', drop: 'K', flip: 'L', twist: ';' }
/** 键帽在 KEYS_RECT 内的四个位置。 */
export const KEY_SLOTS: Record<Move, { x: number, y: number, w: number, h: number }> = {
  pick: { x: KEYS_RECT.x + 60, y: KEYS_RECT.y + 8, w: 110, h: 40 },
  drop: { x: KEYS_RECT.x + 190, y: KEYS_RECT.y + 8, w: 110, h: 40 },
  flip: { x: KEYS_RECT.x + 320, y: KEYS_RECT.y + 8, w: 110, h: 40 },
  twist: { x: KEYS_RECT.x + 450, y: KEYS_RECT.y + 8, w: 110, h: 40 },
}

/** 键帽命中测试:返回点中的动作,没有返回 null。 */
export function keyAt(x: number, y: number): Move | null {
  for (const m of ['pick', 'drop', 'flip', 'twist'] as Move[]) {
    const r = KEY_SLOTS[m]
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return m
  }
  return null
}

const HELP_LINES: readonly string[] = [
  '翻花绳 · 规则与技巧',
  '1. 目标:看完示范后按顺序复刻每个花式,完成本关全部花式过关,共 5 关。',
  '2. 示范:动作条上会逐个高亮,记住顺序——J 取、K 放、L 翻、; 转。',
  '3. 按对前进一步,按错回到本花式开头并扣一命;3 命用完或超时即失败。',
  '4. 完成一个花式回一命(上限 3)——稳住节奏就能一直玩下去。',
  '5. 越往后花式更长、示范更快,先在脑子里过一遍再动手。',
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
  hudPair(ctx, 150, y, '命', String(state.lives) + '/' + String(MAX_LIVES), 'left', state.lives <= 1 ? THEME.bad : THEME.text)
  hudPair(ctx, 250, y, '花式', (state.ti + 1) + '/' + state.tricks.length, 'left', THEME.good)
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

/**
 * 绳形:按 (ti, done) 确定性的几何图案。每个花式一个基础形,每完成一步多一道弯;
 * 完成时金光。用贝塞尔画双手之间的几条弦。
 */
function drawString(ctx: CanvasRenderingContext2D, state: CatState, view: CatView): void {
  drawCard(ctx, STRING_RECT, 12)
  const cx = STRING_RECT.x + STRING_RECT.w / 2
  const cy = STRING_RECT.y + STRING_RECT.h / 2
  const trick = state.tricks[state.ti]
  const n = trick?.moves.length ?? 0
  const progress = state.stage === 'done' ? n : state.done
  const done = state.stage === 'done'
  // 双手。
  ctx.fillStyle = '#e8b090'
  for (const sx of [-1, 1]) {
    ctx.beginPath()
    ctx.arc(cx + sx * 230, cy, 16, 0, Math.PI * 2)
    ctx.fill()
  }
  // 弦:基础两条 + 每步一道弯。
  const strings: { x0: number, y0: number, x1: number, y1: number, cx1: number, cy1: number, cx2: number, cy2: number }[] = []
  strings.push({ x0: cx - 230, y0: cy - 6, x1: cx + 230, y1: cy - 6, cx1: cx, cy1: cy - 60 - state.ti * 6, cx2: cx, cy2: cy - 60 - state.ti * 6 })
  strings.push({ x0: cx - 230, y0: cy + 6, x1: cx + 230, y1: cy + 6, cx1: cx, cy1: cy + 50, cx2: cx, cy2: cy + 50 })
  for (let k = 0; k < progress; k += 1) {
    const phase = k / Math.max(1, n)
    const amp = 70 * (1 - phase) + 20
    const dir = k % 2 === 0 ? -1 : 1
    strings.push({
      x0: cx - 200 + k * 18,
      y0: cy + dir * 30,
      x1: cx + 200 - k * 18,
      y1: cy - dir * 30,
      cx1: cx - 60 + k * 10,
      cy1: cy + dir * amp,
      cx2: cx + 60 - k * 10,
      cy2: cy - dir * amp,
    })
  }
  ctx.lineWidth = 2.5
  ctx.lineCap = 'round'
  for (const s of strings) {
    ctx.strokeStyle = done ? THEME.gold : (state.stage === 'play' ? '#f0e0c0' : '#c8c0b0')
    ctx.beginPath()
    ctx.moveTo(s.x0, s.y0)
    ctx.bezierCurveTo(s.cx1, s.cy1, s.cx2, s.cy2, s.x1, s.y1)
    ctx.stroke()
  }
  ctx.lineWidth = 1
  ctx.lineCap = 'butt'
  if (done) {
    const pulse = 0.3 + Math.sin(view.clockMs * 0.02) * 0.2
    ctx.strokeStyle = 'rgba(224,175,104,' + pulse.toFixed(2) + ')'
    ctx.lineWidth = 12
    for (const s of strings) {
      ctx.beginPath()
      ctx.moveTo(s.x0, s.y0)
      ctx.bezierCurveTo(s.cx1, s.cy1, s.cx2, s.cy2, s.x1, s.y1)
      ctx.stroke()
    }
    ctx.lineWidth = 1
  }
  // 花式名。
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = done ? THEME.gold : THEME.textMuted
  ctx.fillText(trick?.name ?? '', cx, STRING_RECT.y + 24)
}

/** 动作序列条:示范高亮 / 已完成绿 / 下一个金脉冲 / 其余灰。 */
function drawSequence(ctx: CanvasRenderingContext2D, state: CatState, view: CatView): void {
  drawCard(ctx, SEQ_RECT, 10)
  const trick = state.tricks[state.ti]
  if (trick === undefined) return
  const n = trick.moves.length
  const total = 44
  const gap = 8
  const w = Math.min(52, (SEQ_RECT.w - 24 - gap * (n - 1)) / n)
  const x0 = SEQ_RECT.x + (SEQ_RECT.w - (w * n + gap * (n - 1))) / 2
  const y = SEQ_RECT.y + 10
  const h = SEQ_RECT.h - 20
  for (let i = 0; i < n; i += 1) {
    const m = trick.moves[i]!
    const x = x0 + i * (w + gap)
    let fill = '#2a2a3a'
    let text: string = THEME.textMuted
    if (state.stage === 'demo') {
      if (i === state.demoI) { fill = accent(0); text = '#15151b' }
    } else if (state.stage === 'play') {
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
  void total
}

/** 四个键帽。 */
function drawKeys(ctx: CanvasRenderingContext2D, state: CatState, view: CatView): void {
  const next: Move | null = state.stage === 'play' ? state.tricks[state.ti]?.moves[state.done] ?? null : null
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
  void view
}

function drawStatus(ctx: CanvasRenderingContext2D, state: CatState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 19
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('错') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.good) : THEME.textMuted
  const tip = state.stage === 'demo' ? '看示范,记住顺序…' : state.stage === 'done' ? '漂亮!' : '照着顺序按'
  ctx.fillText(state.noticeTimer > 0 ? state.notice : tip, STATUS_RECT.x + 14, y, 420)
  hudPair(ctx, STATUS_RECT.x + STATUS_RECT.w - 14, y, '时间', String(Math.max(0, Math.ceil(state.limit - state.time))) + 's', 'right', state.limit - state.time < 10 ? THEME.bad : THEME.text)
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
  drawKeys(ctx, state, view)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '绳上生花 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, state.lives <= 0 ? '绳断了' : '时间到了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
