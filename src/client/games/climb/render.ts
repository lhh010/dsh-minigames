/**
 * Climb 纯渲染：岩壁、岩点、攀登者与 HUD 全部由状态推导，不持有可变状态。
 * 帮助面板在函数最末绘制（最顶层），任何阶段都可打开。
 */
import {
  THEME, accent, glow, noGlow, drawBackground, roundRectPath, drawOverlay, hudPair,
  type ParticleSystem,
} from '../theme.ts'
import {
  REACH, VIEW_H, VIEW_W, WALL_X0, WALL_X1, currentWall, handHold, holdDist,
  STAMINA_MAX, SUMMIT_MS, type ClimbState,
} from './engine.ts'

/** 渲染选项（DOM 侧持有的界面状态）。 */
export interface RenderOpts {
  /** 帮助面板是否打开。 */
  helpOpen?: boolean
  /** 是否暂停（暂停幕布）。 */
  paused?: boolean
  /** 粒子系统（抓点/登顶反馈），在场景之后、覆盖层之前绘制。 */
  particles?: ParticleSystem
  /** 粒子推进的毫秒数。 */
  dtMs?: number
}

/** 世界 y=0 的屏幕位置（底部留出提示行）。 */
const GROUND_SY = VIEW_H - 46

/** 帮助按钮矩形（固定 60x24）。 */
const HELP_RECT = { x: 408, y: 8, w: 60, h: 24 }

/** 体力条矩形（固定宽度，数值变化不移动布局）。 */
const STAMINA_RECT = { x: 16, y: 14, w: 186, h: 12 }

/** 登顶进度条矩形。 */
const SUMMIT_RECT = { x: 16, y: 30, w: 186, h: 8 }

/** 帮助面板行文案（不超过 8 行）。 */
const HELP_LINES: readonly string[] = [
  '点击岩点：空闲手抓向该点',
  '1 / 2：左右手抓上方最近可达点',
  '岩点：绿=省力 金=微回复 红=费力',
  '双手并到同一点可休息回体力',
  '体力耗尽会坠落，登顶后坚持 2 秒',
  'H 帮助 · P 暂停 · R 重开',
]

/**
 * 世界坐标转屏幕 y。
 * @param worldY - 世界高度。
 * @param camY - 相机高度。
 * @returns 屏幕 y。
 */
export function screenY(worldY: number, camY: number): number {
  return GROUND_SY - (worldY - camY)
}

/** 岩点配色。 */
function holdColor(type: string): string {
  if (type === 'jug') return THEME.good
  if (type === 'pocket') return THEME.gold
  return THEME.bad
}

/** 岩点半径。 */
function holdRadius(type: string): number {
  if (type === 'jug') return 9
  if (type === 'pocket') return 7
  return 5
}

/** 岩壁底色与斑点（由相机高度决定，纯函数）。 */
function drawRock(ctx: CanvasRenderingContext2D, camY: number): void {
  roundRectPath(ctx, WALL_X0 - 56, 0, WALL_X1 - WALL_X0 + 76, VIEW_H, 14)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 2
  ctx.stroke()
  // 网格对齐的确定性斑点：随相机滚动产生岩面纹理。
  ctx.fillStyle = 'rgba(52,52,74,0.6)'
  const firstRow = Math.floor(camY / 34)
  for (let row = firstRow - 1; row * 34 < camY + VIEW_H + 34; row += 1) {
    for (let col = 0; col < 7; col += 1) {
      const hash = Math.abs(Math.sin(row * 12.9898 + col * 78.233)) % 1
      const sx = WALL_X0 - 48 + col * 52 + hash * 20
      const sy = screenY(row * 34 + hash * 18, camY)
      ctx.fillRect(sx, sy, 3 + hash * 3, 2 + hash * 2)
    }
  }
}

/** 岩点 + 可达高亮 + 登顶旗帜。 */
function drawHolds(ctx: CanvasRenderingContext2D, state: ClimbState): void {
  const wall = currentWall(state)
  const low = handHold(state, 0).y <= handHold(state, 1).y ? handHold(state, 0) : handHold(state, 1)
  for (const h of wall.holds) {
    const sy = screenY(h.y, state.camY)
    if (sy < -24 || sy > VIEW_H + 24) continue
    const color = holdColor(h.type)
    // 低手可达的岩点加一圈高亮描边，提示可行进目标。
    if (!state.over && state.phase === 'climb' && h.id !== low.id && holdDist(low, h) <= REACH) {
      ctx.beginPath()
      ctx.arc(h.x, sy, holdRadius(h.type) + 5, 0, Math.PI * 2)
      ctx.strokeStyle = accent(0)
      ctx.lineWidth = 1.5
      ctx.stroke()
    }
    glow(ctx, color, 7)
    ctx.beginPath()
    ctx.arc(h.x, sy, holdRadius(h.type), 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
    noGlow(ctx)
  }
  // 登顶旗帜与墙顶横线。
  const topSy = screenY(wall.height, state.camY)
  if (topSy > -30 && topSy < VIEW_H + 30) {
    ctx.strokeStyle = THEME.textMuted
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(WALL_X0 - 56, topSy)
    ctx.lineTo(WALL_X1 + 20, topSy)
    ctx.stroke()
    const summit = wall.holds.find((h) => h.summit)
    if (summit !== undefined) {
      ctx.font = '18px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = THEME.gold
      ctx.fillText('🚩', summit.x, topSy - 10)
    }
  }
}

/** 攀登者：躯干圆 + 头 + 双臂连线。 */
function drawClimber(ctx: CanvasRenderingContext2D, state: ClimbState): void {
  const a = handHold(state, 0)
  const b = handHold(state, 1)
  const ax = a.x
  const ay = screenY(a.y, state.camY)
  const bx = b.x
  const by = screenY(b.y, state.camY)
  const cx = (ax + bx) / 2
  const cy = (ay + by) / 2 + 10
  ctx.strokeStyle = THEME.text
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(ax, ay)
  ctx.lineTo(cx, cy + 14)
  ctx.lineTo(bx, by)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx, cy + 14, 7, 0, Math.PI * 2)
  ctx.fillStyle = accent(1)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cx, cy - 2, 9, 0, Math.PI * 2)
  ctx.fillStyle = THEME.text
  ctx.fill()
}

/** HUD：体力条、关卡/高度、登顶进度、底部提示。 */
function drawHud(ctx: CanvasRenderingContext2D, state: ClimbState): void {
  // 体力条（固定宽度矩形，填充比例变化不影响布局）。
  roundRectPath(ctx, STAMINA_RECT.x, STAMINA_RECT.y, STAMINA_RECT.w, STAMINA_RECT.h, 6)
  ctx.fillStyle = THEME.panelEdge
  ctx.fill()
  const ratio = Math.max(0, state.stamina / STAMINA_MAX)
  if (ratio > 0) {
    roundRectPath(ctx, STAMINA_RECT.x, STAMINA_RECT.y, STAMINA_RECT.w * ratio, STAMINA_RECT.h, 6)
    ctx.fillStyle = ratio > 0.5 ? THEME.good : ratio > 0.25 ? THEME.gold : THEME.bad
    ctx.fill()
  }
  hudPair(ctx, 16, 56, '关卡', state.level + '/' + state.walls.length)
  // 高度右对齐：数字变化向左扩展，不动布局。
  hudPair(ctx, VIEW_W - 12, 56, '高度', Math.floor(state.maxY) + 'm', 'right')
  if (state.phase === 'summit') {
    const k = Math.min(1, state.summitMs / SUMMIT_MS)
    roundRectPath(ctx, SUMMIT_RECT.x, SUMMIT_RECT.y, SUMMIT_RECT.w, SUMMIT_RECT.h, 4)
    ctx.fillStyle = THEME.panelEdge
    ctx.fill()
    roundRectPath(ctx, SUMMIT_RECT.x, SUMMIT_RECT.y, SUMMIT_RECT.w * k, SUMMIT_RECT.h, 4)
    ctx.fillStyle = THEME.gold
    ctx.fill()
  }
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('点击岩点攀爬 · H 帮助 · P 暂停', VIEW_W / 2, VIEW_H - 14)
}

/** 帮助按钮（任何阶段都可见可点）。 */
function drawHelpButton(ctx: CanvasRenderingContext2D): void {
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText('帮助', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + 16)
}

/** 帮助面板（最后绘制，最顶层）。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  const w = 340
  const h = 56 + HELP_LINES.length * 26
  const x = (VIEW_W - w) / 2
  const y = 130
  roundRectPath(ctx, x, y, w, h, 12)
  ctx.fillStyle = 'rgba(13,13,20,0.92)'
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText('帮助', VIEW_W / 2, y + 32)
  ctx.font = '15px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, x + 24, y + 62 + i * 26)
  }
}

/** 覆盖层：坠落 / 胜利 / 暂停。 */
function drawStatusOverlay(ctx: CanvasRenderingContext2D, state: ClimbState, paused: boolean): void {
  if (state.phase === 'fall') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '坠落', '体力耗尽 · 按 R 或点击重开', THEME.bad)
  } else if (state.phase === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '登顶成功', '三面岩壁全部完成 · 按 R 重来', THEME.gold)
  } else if (paused) {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  }
}

/**
 * 渲染一帧。按 phase 与选项分支：攀爬/登顶画场景与 HUD，坠落/胜利/暂停
 * 画对应幕布，帮助面板始终最后绘制。
 * @param ctx - 2d 上下文。
 * @param state - 游戏状态。
 * @param opts - 界面选项（帮助开关、暂停、粒子）。
 */
export function renderClimb(ctx: CanvasRenderingContext2D, state: ClimbState, opts?: RenderOpts): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawRock(ctx, state.camY)
  drawHolds(ctx, state)
  drawClimber(ctx, state)
  const particles = opts?.particles
  if (particles !== undefined) particles.tick(ctx, opts?.dtMs ?? 16)
  drawHud(ctx, state)
  drawStatusOverlay(ctx, state, opts?.paused === true)
  drawHelpButton(ctx)
  if (opts?.helpOpen === true) drawHelpPanel(ctx)
}
