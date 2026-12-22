/**
 * 打水漂(stoneskip)纯 Canvas 渲染层:侧视湖面——左侧出手点、虚线瞄准(以出手点为参照指向鼠标)、
 * 力度摆动条;石片飞行留轨迹,触水弹起画水花;顶部风力指示;落水后显示本掷结果。
 * 顶部 HUD(关卡 / 掷数 / 本关分 / 右锚总分)与右上角 60x24「说明」按钮。渲染末尾按显式
 * 阶段分支(playing / paused / win / over)绘制遮罩,最后在最顶层绘制帮助面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  ANGLE_MAX,
  ANGLE_MIN,
 LEVEL_COUNT,
  RIVER_LEN,
 SPEED_MAX,
  SPEED_MIN,
  THROW_X,
  THROW_Y,
  VIEW_H,
  VIEW_W,
  WATER_Y,
  readPhase,
  type Phase,
  type StoneState,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
export const STATUS_RECT = { x: 16, y: 350, w: 608, h: 40 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const

/** 水面在屏幕上的 y(引擎 WATER_Y 即屏幕 y)。 */
const WATER_SCREEN_Y = WATER_Y

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface StoneView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
  /** 鼠标逻辑坐标(用于瞄准虚线)。 */
  aim: { x: number, y: number } | null
  /** 石片轨迹点(渲染层维护)。 */
  trail: { x: number, y: number }[]
  /** 水花特效。 */
  splashes: { x: number, t: number }[]
  /** 相机左缘的世界 x。 */
  camX: number
}

const HELP_LINES: readonly string[] = [
  '打水漂 · 规则与技巧',
  '1. 目标:每关 5 掷,累计弹跳分达到目标过关,共 5 关;掷数用完未达标或超时即失败。',
  '2. 瞄准:移动鼠标设定入水角(箭指向鼠标,5°..40°)——入水角越小越容易弹起。',
  '3. 蓄力:按住左键/空格力度来回摆动,松手掷出;力度越大飞得越远、弹得越多。',
  '4. 计分:每弹起一次 +1 分,飞得远再加远度分;沉没(0 跳)不得分。',
  '5. 侧风:顶部箭头显示风向风力,会改变飞行距离——顺风更远,逆风更近。',
  '6. 按住左键/空格蓄力松手掷出 · P 暂停 · R 重开 · H 说明。',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: StoneState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '掷数', String(state.throws), 'left', state.throws <= 1 ? THEME.bad : THEME.text)
  hudPair(ctx, 250, y, '本关', state.score + '/' + state.target, 'left', state.score >= state.target ? THEME.good : THEME.text)
  // 风力:居中画箭头。
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('风', 380, y)
  if (state.wind !== 0) {
    const w = Math.min(60, Math.abs(state.wind) * 1.2)
    const dir = state.wind > 0 ? 1 : -1
    ctx.strokeStyle = dir > 0 ? THEME.good : THEME.bad
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(400, y - 4)
    ctx.lineTo(400 + w * dir, y - 4)
    ctx.lineTo(400 + (w - 6) * dir, y - 9)
    ctx.moveTo(400 + w * dir, y - 4)
    ctx.lineTo(400 + (w - 6) * dir, y + 1)
    ctx.stroke()
    ctx.lineWidth = 1
  }
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '总分', String(Math.round(state.total)), 'right', THEME.gold)
}

/**
 * 计算相机左缘:飞行中让石片固定在屏幕 35% 处;待掷时平滑回到出手点。
 * @param state - 游戏状态。
 * @param camX - 上一帧相机位置(平滑用)。
 * @returns 本帧相机左缘的世界 x。
 */
export function cameraX(state: StoneState, camX: number): number {
  const target = state.stone === null ? 0 : Math.max(0, state.stone.x - VIEW_W * 0.35)
  return camX + (target - camX) * 0.12
}

/** 湖面与天空(世界 x 经相机 camX 转屏幕)。 */
function drawScene(ctx: CanvasRenderingContext2D, state: StoneState, view: StoneView): void {
  const cam = view.camX
 // 天空渐变感:两段色块。
  ctx.fillStyle = '#1a2340'
  ctx.fillRect(0, 54, VIEW_W, WATER_SCREEN_Y - 54)
  ctx.fillStyle = '#121a30'
  ctx.fillRect(0, 54, VIEW_W, 80)
  // 远山:按世界坐标周期重复(周期 800),0.4 视差——滚动时能看出在前进。
  ctx.fillStyle = '#232c48'
  const P = 800
  const px0 = -((cam * 0.4) % P)
  ctx.beginPath()
  ctx.moveTo(-10, WATER_SCREEN_Y)
  for (let k = 0; k <= 2; k += 1) {
    const bx = px0 + k * P
    ctx.lineTo(bx + 120, WATER_SCREEN_Y - 70)
    ctx.lineTo(bx + 260, WATER_SCREEN_Y - 30)
    ctx.lineTo(bx + 400, WATER_SCREEN_Y - 90)
    ctx.lineTo(bx + 560, WATER_SCREEN_Y - 40)
    ctx.lineTo(bx + P, WATER_SCREEN_Y - 60)
  }
  ctx.lineTo(VIEW_W + 10, WATER_SCREEN_Y - 60)
  ctx.lineTo(VIEW_W + 10, WATER_SCREEN_Y)
  ctx.closePath()
  ctx.fill()
  // 水面。
  ctx.fillStyle = '#1b3a5a'
  ctx.fillRect(0, WATER_SCREEN_Y, VIEW_W, VIEW_H - WATER_SCREEN_Y)
  ctx.strokeStyle = 'rgba(125,207,255,0.25)'
  ctx.lineWidth = 1
  for (let i = 0; i < 6; i += 1) {
    const yy = WATER_SCREEN_Y + 8 + i * 7
    const off = ((view.clockMs * 0.03 + i * 23) % 60) - (cam % 60)
    ctx.beginPath()
    for (let xx = -60; xx < VIEW_W + 60; xx += 60) {
      ctx.moveTo(xx - off, yy)
      ctx.lineTo(xx - off + 30, yy)
    }
    ctx.stroke()
  }
  // 岸边树:世界坐标每 300 一棵(视差 0.7),让滚动有近处参照。
  ctx.fillStyle = '#2f4a3a'
  const T = 300
  const tx0 = -((cam * 0.7) % T)
  for (let k = 0; k <= 3; k += 1) {
    const bx = tx0 + k * T + 150
    ctx.beginPath()
    ctx.moveTo(bx, WATER_SCREEN_Y)
    ctx.lineTo(bx - 22, WATER_SCREEN_Y)
    ctx.lineTo(bx - 14, WATER_SCREEN_Y - 40)
    ctx.lineTo(bx + 14, WATER_SCREEN_Y - 40)
    ctx.lineTo(bx + 22, WATER_SCREEN_Y)
    ctx.closePath()
    ctx.fill()
  }
  // 出手点:岸边石头(只在相机附近可见)。
  const sx = -cam
  if (sx > -100) {
    ctx.fillStyle = '#4a4030'
    ctx.fillRect(sx, THROW_Y + 10, 90, WATER_SCREEN_Y - THROW_Y + 20)
    ctx.fillStyle = '#6b5a3b'
    ctx.beginPath()
    ctx.ellipse(sx + THROW_X - 10, THROW_Y + 14, 26, 12, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  // 河面尽头标志。
  const ex = RIVER_LEN - cam
  if (ex < VIEW_W + 40) {
    ctx.fillStyle = 'rgba(224,175,104,0.35)'
    ctx.fillRect(ex - 4, WATER_SCREEN_Y - 40, 8, 40)
  }
  void state
}

/** 瞄准虚线(以出手点为参照指向鼠标)与力度条。 */
function drawAim(ctx: CanvasRenderingContext2D, state: StoneState, view: StoneView): void {
  if (state.stone !== null || state.phase !== 'playing') return
  const len = 110
  const ex = THROW_X + Math.cos(state.angle) * len
  const ey = THROW_Y - Math.sin(state.angle) * len
  ctx.setLineDash([5, 5])
  ctx.strokeStyle = state.charging ? THEME.gold : 'rgba(226,226,238,0.5)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(THROW_X, THROW_Y)
  ctx.lineTo(ex, ey)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.lineWidth = 1
  // 手中石片。
  ctx.fillStyle = '#c8c0b0'
  ctx.beginPath()
  ctx.ellipse(THROW_X, THROW_Y, 7, 4, -state.angle, 0, Math.PI * 2)
  ctx.fill()
  if (state.charging) {
    // 力度条:出手点上方。
    const bx = THROW_X - 30
    const by = THROW_Y - 50
    roundRectPath(ctx, bx, by, 60, 10, 5)
    ctx.fillStyle = '#12131c'
    ctx.fill()
    const pw = Math.round(60 * state.power)
    if (pw > 2) {
      roundRectPath(ctx, bx, by, pw, 10, 5)
      ctx.fillStyle = state.power > 0.85 ? THEME.bad : state.power > 0.6 ? THEME.gold : THEME.good
      ctx.fill()
    }
    ctx.font = '600 11px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.text
    ctx.fillText('力度 ' + Math.round(state.power * 100) + '%', THROW_X, by - 6)
  }
  void view
}

/** 石片与轨迹、水花。 */
function drawStone(ctx: CanvasRenderingContext2D, state: StoneState, view: StoneView): void {
  for (const sp of view.splashes) {
    const k = 1 - sp.t / 0.5
    ctx.strokeStyle = 'rgba(200,230,255,' + (k * 0.8).toFixed(2) + ')'
    ctx.lineWidth = 1.5
    for (let i = 0; i < 5; i += 1) {
      const ang = -Math.PI / 2 + (i - 2) * 0.5
      const r = 6 + k * 14
      ctx.beginPath()
      ctx.moveTo(sp.x - view.camX, WATER_SCREEN_Y)
      ctx.lineTo(sp.x - view.camX + Math.cos(ang) * r, WATER_SCREEN_Y + Math.sin(ang) * r)
      ctx.stroke()
    }
    ctx.lineWidth = 1
  }
  if (view.trail.length > 1) {
    ctx.strokeStyle = 'rgba(226,226,238,0.25)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(view.trail[0]!.x - view.camX, view.trail[0]!.y)
    for (const p of view.trail) ctx.lineTo(p.x - view.camX, p.y)
    ctx.stroke()
  }
  const st = state.stone
  if (st === null) return
  ctx.fillStyle = '#e8e0d0'
  ctx.beginPath()
  ctx.ellipse(st.x - view.camX, st.y, 7, 4, Math.atan2(st.vy, st.vx), 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#8a8070'
  ctx.stroke()
}

function drawStatus(ctx: CanvasRenderingContext2D, state: StoneState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 25
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const good = state.lastResult.indexOf('跳') >= 0 || state.lastResult.indexOf('达标') >= 0
  if (state.resultT > 0) {
    ctx.fillStyle = good ? THEME.good : THEME.bad
    ctx.fillText(state.lastResult, STATUS_RECT.x + 14, y, 380)
  } else {
    ctx.fillStyle = state.noticeTimer > 0 ? THEME.gold : THEME.textMuted
    ctx.fillText(state.noticeTimer > 0 ? state.notice : (state.charging ? '松手掷出' : '移动鼠标瞄准,按住蓄力'), STATUS_RECT.x + 14, y, 380)
  }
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

export function resolveRenderPhase(state: StoneState, view: StoneView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染打水漂完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态(瞄准坐标、轨迹、水花)。
 */
export function renderSkip(ctx: CanvasRenderingContext2D, state: StoneState, view: StoneView): void {
 drawBackground(ctx, VIEW_W, VIEW_H)
  view.camX = cameraX(state, view.camX)
 drawHud(ctx, state)
  drawScene(ctx, state, view)
  drawStone(ctx, state, view)
  drawAim(ctx, state, view)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '石片入湖 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, state.throws <= 0 ? '掷数用完' : '时间到了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
