/**
 * 投壶（touhu）纯 Canvas 渲染层：夜色庭院，左侧投手、右侧壶（含壶座），
 * 顶部 HUD（关卡 / 箭 / 中 / 风 / 右锚得分）与右上角 60x24「说明」按钮，
 * 底部状态栏（力度条、仰角、横幅短讯、右锚快捷键）。渲染末尾按显式阶段
 * 分支（playing / paused / roundClear / win / over）绘制遮罩，最后在最顶层
 * 绘制帮助面板（15-16px，8 行）与「说明」按钮。本模块纯绘制，不修改逻辑。
 */
import {
  THEME,
  accent,
  drawBackground,
  drawOverlay,
  glow,
  hudPair,
  noGlow,
  roundRectPath,
  type ParticleSystem,
} from '../theme.ts'
import {
  ARROW_LEN,
  GROUND_Y,
  LAUNCH_X,
  LAUNCH_Y,
  POT_BODY_W,
  POT_NECK_H,
  ROUND_COUNT,
  VIEW_H,
  VIEW_W,
  mouthY,
  windLabel,
  type TouhuState,
} from './engine.ts'

/** 逻辑矩形描述。 */
export interface Rect {
  /** 左上角 x。 */
  x: number
  /** 左上角 y。 */
  y: number
  /** 宽度。 */
  w: number
  /** 高度。 */
  h: number
}

/** 顶部 HUD 面板矩形（16..572 x 10..44）。 */
export const HUD_RECT: Rect = { x: 16, y: 10, w: 556, h: 34 }
/** 右上角 60x24 说明按钮矩形（584..644 x 15..39，与 HUD 间距 12px）。 */
export const HELP_RECT: Rect = { x: 584, y: 15, w: 60, h: 24 }
/** 底部状态栏矩形（16..624 x 352..388）。 */
export const STATUS_RECT: Rect = { x: 16, y: 352, w: 608, h: 36 }
/** 力度条矩形（60..160 x 364..376）。 */
export const POWER_RECT: Rect = { x: 60, y: 364, w: 100, h: 12 }
/** 横幅底板矩形（220..420 x 104..136，居中）。 */
export const BANNER_RECT: Rect = { x: 220, y: 104, w: 200, h: 32 }
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，90..550 x 70..330）。 */
export const HELP_PANEL: Rect = { x: 90, y: 70, w: 460, h: 260 }

/** 渲染所需的视图状态（由 index.ts 维护）。 */
export interface TouhuView {
  /** 是否暂停。 */
  paused: boolean
  /** 帮助面板是否展开。 */
  helpOpen: boolean
  /** 粒子池（投中 / 弹出特效）。 */
  particles: ParticleSystem
  /** 距上一帧毫秒数（驱动粒子）。 */
  dtMs: number
  /** 累计渲染毫秒数（驱动风力指示漂移）。 */
  clockMs: number
}

/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'playing' | 'paused' | 'roundClear' | 'win' | 'over'

/** 帮助面板完整文案（共 8 行：1 行 16px 标题 + 7 行 15px 规则）。 */
const HELP_LINES: readonly string[] = [
  '投壶 · 规则与技巧',
  '1. 目标：每轮 4 箭，投中 2 箭即过关，共 5 关。',
  '2. 瞄准：箭指向鼠标（以出手点为参照，20°..70°），虚线为出手方向。',
  '3. 蓄力：按住空格或左键，力度条来回摆动，松手放箭。',
  '4. 壶耳：箭碰到壶口两端会弹跳翻转，差一点也能晃进壶里。',
  '5. 计分：只有箭在壶内停稳才算中；初箭双倍，连中 3 箭额外 +15。',
  '6. 关卡：壶口渐窄、壶登高台、起侧风、力度摆动加快，留意公告。',
  '7. 按键：P 暂停 · R 重开 · H 或点右上「说明」开关本页。',
]

/** 壶体主色 / 高光 / 暗部。 */
const POT_FILL = '#2b2b3d'
const POT_LIGHT = '#3d3d55'
const POT_DARK = '#1a1a26'

/**
 * 点是否落在矩形内部。
 * @param rect - 目标矩形。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否命中。
 */
function inside(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h
}

/**
 * 命中测试：右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中说明按钮。
 */
export function helpButtonHit(x: number, y: number): boolean {
  return inside(HELP_RECT, x, y)
}

/**
 * 根据逻辑状态与暂停标志解析显式渲染阶段。
 * @param state - 对局状态。
 * @param view - 视图状态。
 * @returns 当前渲染阶段。
 */
export function resolveRenderPhase(state: TouhuState, view: TouhuView): RenderPhase {
  if (view.paused) return 'paused'
  if (state.phase === 'over') return 'over'
  if (state.phase === 'win') return 'win'
  if (state.phase === 'roundClear') return 'roundClear'
  return 'playing'
}

/** 绘制通用圆角底板。 */
function drawCard(ctx: CanvasRenderingContext2D, rect: Rect, r = 10): void {
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, r)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
}

/** 把弧度写成「45°」文本。 */
function degText(rad: number): string {
  return Math.round((rad * 180) / Math.PI) + '°'
}

/** 顶部 HUD：左四项固定起点左锚 + 右锚得分（同水平带净距均 >= 33px）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: TouhuState): void {
  drawCard(ctx, HUD_RECT, 9)
  const y = 31
  hudPair(ctx, 24, y, '关卡', state.round + '/' + ROUND_COUNT, 'left', THEME.text)
  hudPair(ctx, 110, y, '箭', String(state.arrowsLeft), 'left', accent(0))
  hudPair(ctx, 180, y, '中', state.inCount + '/2', 'left', state.inCount >= 2 ? THEME.good : THEME.text)
  hudPair(ctx, 260, y, '风', windLabel(state.wind), 'left', Math.abs(state.wind) >= 25 ? THEME.gold : THEME.textMuted)
  hudPair(ctx, 560, y, '得分', String(state.score), 'right', THEME.gold)
}

/** 夜色庭院背景：地面、远山剪影、星空点（确定性，不用随机）。 */
function drawScenery(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#14141f'
  for (let i = 0; i < 5; i += 1) {
    const cx = 120 + i * 140
    ctx.beginPath()
    ctx.moveTo(cx - 110, GROUND_Y)
    ctx.lineTo(cx, GROUND_Y - 70 - (i % 3) * 26)
    ctx.lineTo(cx + 110, GROUND_Y)
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = 'rgba(226,226,238,0.35)'
  for (let i = 0; i < 18; i += 1) {
    const sx = (i * 97) % VIEW_W
    const sy = 56 + ((i * 53) % 60)
    const s = i % 4 === 0 ? 2 : 1
    ctx.fillRect(sx, sy, s, s)
  }
  ctx.fillStyle = '#20202e'
  ctx.fillRect(0, GROUND_Y, VIEW_W, VIEW_H - GROUND_Y)
  ctx.fillStyle = THEME.panelEdge
  ctx.fillRect(0, GROUND_Y, VIEW_W, 2)
  ctx.fillStyle = 'rgba(226,226,238,0.08)'
  for (let x = 10; x < VIEW_W; x += 48) ctx.fillRect(x, GROUND_Y + 10, 22, 2)
}

/** 侧风指示：天空中的三枚漂移箭头。 */
function drawWind(ctx: CanvasRenderingContext2D, state: TouhuState, clockMs: number): void {
  const wind = state.wind
  if (Math.abs(wind) < 1) return
  const dir = wind > 0 ? 1 : -1
  const speed = Math.min(90, 20 + Math.abs(wind))
  ctx.strokeStyle = 'rgba(224,175,104,0.7)'
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  for (let i = 0; i < 3; i += 1) {
    const span = 320
    const raw = (((clockMs / 1000) * speed + i * 110) % span + span) % span
    const x = dir > 0 ? 280 + raw : 600 - raw
    const y = 78 + (i % 2) * 10
    ctx.beginPath()
    ctx.moveTo(x - 16 * dir, y - 5)
    ctx.lineTo(x, y)
    ctx.lineTo(x - 16 * dir, y + 5)
    ctx.stroke()
  }
  ctx.lineCap = 'butt'
  ctx.lineWidth = 1
}

/** 一支箭（以中心为原点、沿 +x 方向）。 */
function drawArrowShape(ctx: CanvasRenderingContext2D, len: number): void {
  const half = len / 2
  ctx.strokeStyle = '#d9c7a0'
  ctx.lineWidth = 2.5
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-half, 0)
  ctx.lineTo(half - 7, 0)
  ctx.stroke()
  ctx.fillStyle = THEME.gold
  ctx.beginPath()
  ctx.moveTo(half, 0)
  ctx.lineTo(half - 9, -4)
  ctx.lineTo(half - 9, 4)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = accent(5)
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(-half + 2, 0)
  ctx.lineTo(-half + 9, -5)
  ctx.moveTo(-half + 6, 0)
  ctx.lineTo(-half + 13, -5)
  ctx.stroke()
  ctx.lineCap = 'butt'
  ctx.lineWidth = 1
}

/** 在任意位置按朝向绘制一支箭。 */
function drawArrowAt(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number, len: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  drawArrowShape(ctx, len)
  ctx.restore()
}

/** 左侧投手：头、躯干、腿，持箭手臂指向出手点。 */
function drawPlayer(ctx: CanvasRenderingContext2D, state: TouhuState): void {
  const px = 56
  const footY = GROUND_Y
  ctx.fillStyle = '#2a2a3a'
  ctx.fillRect(px - 2, footY - 36, 6, 36)
  ctx.fillRect(px + 10, footY - 36, 6, 36)
  ctx.fillRect(px - 6, footY - 3, 12, 3)
  ctx.fillRect(px + 8, footY - 3, 12, 3)
  ctx.fillStyle = accent(1)
  roundRectPath(ctx, px - 6, footY - 72, 24, 40, 8)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(px + 6, footY - 82, 8, 0, Math.PI * 2)
  ctx.fillStyle = '#e8c9a8'
  ctx.fill()
  ctx.fillStyle = '#1b1b26'
  ctx.beginPath()
  ctx.arc(px + 6, footY - 86, 8, Math.PI, 0)
  ctx.fill()
  ctx.strokeStyle = '#e8c9a8'
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(px + 14, footY - 64)
  ctx.lineTo(LAUNCH_X, LAUNCH_Y)
  ctx.stroke()
  ctx.lineCap = 'butt'
  ctx.lineWidth = 1
  if (state.phase === 'aim') {
    // 手中之箭随仰角转向；蓄力时箭尾微微后拉。
    const pull = state.charging ? 6 + state.power * 6 : 0
    const hx = LAUNCH_X - Math.cos(state.angle) * pull
    const hy = LAUNCH_Y + Math.sin(state.angle) * pull
    drawArrowAt(ctx, hx, hy, -state.angle, ARROW_LEN)
  }
}

/** 瞄准虚线与端点。 */
function drawAimGuide(ctx: CanvasRenderingContext2D, state: TouhuState): void {
  if (state.phase !== 'aim') return
  const len = 72
  const ex = LAUNCH_X + Math.cos(state.angle) * len
  const ey = LAUNCH_Y - Math.sin(state.angle) * len
  ctx.save()
  ctx.setLineDash([5, 5])
  ctx.strokeStyle = 'rgba(122,162,247,0.6)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(LAUNCH_X + Math.cos(state.angle) * 24, LAUNCH_Y - Math.sin(state.angle) * 24)
  ctx.lineTo(ex, ey)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = accent(0)
  ctx.beginPath()
  ctx.arc(ex, ey, 3, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** 右侧的壶：壶颈、壶肩、壶身、壶座与两端发亮的壶耳，并画出已投入的箭。 */
function drawPot(ctx: CanvasRenderingContext2D, state: TouhuState): void {
  const pot = state.pot
  const cx = pot.x
  const my = mouthY(pot)
  const neck = pot.mouthW / 2
  const half = POT_BODY_W / 2
  const baseY = pot.baseY
  if (pot.standH > 0) {
    ctx.fillStyle = POT_DARK
    ctx.fillRect(cx - 36, baseY, 72, pot.standH)
    ctx.fillStyle = POT_LIGHT
    ctx.fillRect(cx - 36, baseY, 72, 3)
    ctx.strokeStyle = THEME.panelEdge
    ctx.strokeRect(cx - 36, baseY, 72, pot.standH)
  }
  ctx.beginPath()
  ctx.moveTo(cx - neck, my)
  ctx.lineTo(cx - neck, my + POT_NECK_H)
  ctx.lineTo(cx - half, my + POT_NECK_H + 10)
  ctx.lineTo(cx - half, baseY - 10)
  ctx.quadraticCurveTo(cx - half, baseY, cx - half + 10, baseY)
  ctx.lineTo(cx + half - 10, baseY)
  ctx.quadraticCurveTo(cx + half, baseY, cx + half, baseY - 10)
  ctx.lineTo(cx + half, my + POT_NECK_H + 10)
  ctx.lineTo(cx + neck, my + POT_NECK_H)
  ctx.lineTo(cx + neck, my)
  ctx.closePath()
  glow(ctx, POT_LIGHT, 10)
  ctx.fillStyle = POT_FILL
  ctx.fill()
  noGlow(ctx)
  ctx.strokeStyle = POT_LIGHT
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
  // 壶身高光与腰线。
  ctx.fillStyle = 'rgba(255,255,255,0.08)'
  ctx.fillRect(cx - half + 6, my + POT_NECK_H + 14, 5, baseY - my - POT_NECK_H - 30)
  ctx.fillStyle = accent(3)
  ctx.fillRect(cx - half + 2, my + POT_NECK_H + 24, POT_BODY_W - 4, 3)
  // 壶口内腔阴影。
  ctx.fillStyle = '#0f0f18'
  ctx.fillRect(cx - neck + 2, my + 1, neck * 2 - 4, POT_NECK_H - 2)
  // 已投入的箭（斜倚壶中）。
  for (let i = 0; i < state.inCount; i += 1) {
    drawArrowAt(ctx, cx - 8 + i * 8, baseY - 16, -Math.PI / 2 + 0.35 - i * 0.3, 30)
  }
  // 两端壶耳：发亮的弹性点。
  for (const side of [-1, 1]) {
    const rx = cx + side * neck
    glow(ctx, THEME.gold, 8)
    ctx.fillStyle = THEME.gold
    ctx.beginPath()
    ctx.arc(rx, my, 4, 0, Math.PI * 2)
    ctx.fill()
    noGlow(ctx)
  }
}

/** 底部状态栏：力度标签 + 力度条、仰角、提示短讯（限宽 150）+ 右锚快捷键。 */
function drawStatusBar(ctx: CanvasRenderingContext2D, state: TouhuState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 23
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('力度', 28, y)
  roundRectPath(ctx, POWER_RECT.x, POWER_RECT.y, POWER_RECT.w, POWER_RECT.h, 6)
  ctx.fillStyle = '#12131c'
  ctx.fill()
  const pw = Math.round(POWER_RECT.w * state.power)
  if (pw > 0) {
    roundRectPath(ctx, POWER_RECT.x, POWER_RECT.y, Math.max(6, pw), POWER_RECT.h, 6)
    ctx.fillStyle = state.power > 0.85 ? THEME.bad : (state.power > 0.6 ? THEME.gold : accent(0))
    ctx.fill()
  }
  ctx.strokeStyle = THEME.panelEdge
  roundRectPath(ctx, POWER_RECT.x, POWER_RECT.y, POWER_RECT.w, POWER_RECT.h, 6)
  ctx.stroke()
  hudPair(ctx, 180, y, '仰角', degText(state.angle), 'left', accent(5))
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.fillStyle = state.lastResult === 'in' ? THEME.good : (state.lastResult === null ? THEME.textMuted : THEME.bad)
  const tip = state.charging ? '松手放箭' : (state.phase === 'aim' ? '按住空格 / 左键蓄力' : '')
  ctx.fillText(tip, 270, y, 150)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('P 暂停 · R 重开 · H 说明', STATUS_RECT.x + STATUS_RECT.w - 12, y)
}

/** 横幅短讯（居中底板 + 18px 粗体，淡出）。 */
function drawBanner(ctx: CanvasRenderingContext2D, state: TouhuState): void {
  const b = state.banner
  if (b === null || b.t <= 0) return
  const alpha = Math.min(1, b.t / 0.4)
  ctx.globalAlpha = alpha
  roundRectPath(ctx, BANNER_RECT.x, BANNER_RECT.y, BANNER_RECT.w, BANNER_RECT.h, 10)
  ctx.fillStyle = 'rgba(30,30,42,0.9)'
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
  ctx.font = 'bold 18px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = b.text.indexOf('投中') >= 0 || b.text.indexOf('连中') >= 0 ? THEME.gold : THEME.text
  ctx.fillText(b.text, VIEW_W / 2, BANNER_RECT.y + BANNER_RECT.h / 2 + 1, BANNER_RECT.w - 20)
  ctx.textBaseline = 'alphabetic'
  ctx.globalAlpha = 1
}

/** 帮助覆盖面板（15-16px 大字，共 8 行；仅在 helpOpen 时绘于最顶层）。 */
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
  ctx.fillStyle = THEME.text
  for (let i = 1; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 24, HELP_PANEL.y + 36 + i * 30, HELP_PANEL.w - 48)
  }
}

/** 右上角 60x24 说明按钮（永远绘于整帧最后，保证任何阶段可点）。 */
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

/**
 * 渲染投壶完整一帧。
 * 绘制顺序：背景 → 庭院 → 风指示 → 壶 → 投手 → 瞄准线 → 飞行中的箭 → HUD →
 * 底部状态栏 → 横幅 → 粒子 → 按显式阶段分支（playing / paused / roundClear /
 * win / over）绘制遮罩 → 最末尾绘制帮助面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图与动画状态。
 */
export function renderTouhu(ctx: CanvasRenderingContext2D, state: TouhuState, view: TouhuView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawScenery(ctx)
  drawWind(ctx, state, view.clockMs)
  drawPot(ctx, state)
  drawPlayer(ctx, state)
  drawAimGuide(ctx, state)
  const arrow = state.arrow
  if (arrow !== null) drawArrowAt(ctx, arrow.x, arrow.y, arrow.rot, ARROW_LEN)
  drawHud(ctx, state)
  drawStatusBar(ctx, state)
  drawBanner(ctx, state)
  view.particles.tick(ctx, view.dtMs)

  // 显式状态渲染分派：每个对局阶段独立分支。
  const phase = resolveRenderPhase(state, view)
  if (phase === 'playing') {
    // 进行中：无遮罩，完整显示场地与箭。
  } else if (phase === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续 · R 重开')
  } else if (phase === 'roundClear') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '第 ' + state.round + ' 关过关',
      '投中 ' + state.inCount + '/' + (state.inCount + state.arrowsLeft) + ' · 点击或按空格进入下一关',
      THEME.good,
    )
  } else if (phase === 'win') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '五关皆过',
      '总分 ' + state.score + ' · 点击或按 R 再来一轮',
      THEME.gold,
    )
  } else if (phase === 'over') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '投壶失败',
      '第 ' + state.round + ' 关仅中 ' + state.inCount + ' 箭 · 点击或按 R 重来',
      THEME.bad,
    )
  }

  // 最末尾层：帮助面板（help 分支）与 60x24 说明按钮，永远位于最上层。
  if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
