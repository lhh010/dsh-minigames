/**
 * 变色龙（chameleon）纯 Canvas 渲染层：俯视 12x8 地块花园。
 * 顶部 HUD（关卡、已吃、命、鹰况、隐身状态、右锚得分）与右上角 60x24
 * 「说明」按钮；中央为地块花园（脚下地块高亮，肤色与地块异色时头顶
 * 红色叹号、同色时绿色虚线光环）；虫子带视野圈（仅暴露时显示）、逃窜
 * 时拖出速度线；老鹰预警带（红虚线框，越接近扫掠越亮）与横扫影子
 * （深色阴影 + 鸟影）；右侧肤色键位卡（1-5 色块、当前肤色、本关进度）。
 * 底部状态栏左侧动态提示（限宽）、右侧右锚快捷键。渲染末尾按显式状态
 * 分支绘制遮罩（playing / paused / over / win），最后在最顶层绘制帮助
 * 面板（15-16px，8 行）与「说明」按钮。本模块纯绘制，不修改游戏逻辑
 * 状态，不含反引号模板字符串。
 */
import { THEME, accent, drawBackground, drawOverlay, glow, hudPair, noGlow, roundRectPath } from '../theme.ts'
import {
  GRID_H,
  GRID_W,
  LEVEL_COUNT,
  VIEW_H,
  VIEW_W,
  WARNING_SECONDS,
  colorCountFor,
  isHidden,
  quotaFor,
  type ChameleonState,
} from './engine.ts'

/** 逻辑矩形描述。 */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** 顶部 HUD 面板矩形（12..556 x 10..44）。 */
export const HUD_RECT: Rect = { x: 12, y: 10, w: 544, h: 34 }
/** 右上角 60x24 说明按钮矩形（568..628 x 10..34，与 HUD 水平间距 12px）。 */
export const HELP_RECT: Rect = { x: 568, y: 10, w: 60, h: 24 }
/** 花园棋盘矩形（16..496 x 52..372，12x8 地块、每块 40px）。 */
export const BOARD_RECT: Rect = { x: 16, y: 52, w: 480, h: 320 }
/** 肤色键位卡矩形（504..628 x 52..372，与棋盘水平间距 8px）。 */
export const LEGEND_RECT: Rect = { x: 504, y: 52, w: 124, h: 320 }
/** 底部状态栏矩形（12..628 x 380..404）。 */
export const STATUS_RECT: Rect = { x: 12, y: 380, w: 616, h: 24 }
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，40..600 x 60..380）。 */
export const HELP_PANEL: Rect = { x: 40, y: 60, w: 560, h: 320 }

/** 地块边长（px）。 */
const TILE = 40

/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

/** 帮助面板完整文案（共 8 行：1 行 16px 标题 + 7 行 15px 规则）。 */
const HELP_LINES: readonly string[] = [
  '变色龙 · 规则与技巧',
  '1. 目标：方向键 / WASD 移动，空格伸舌吃掉 1.8 格内的虫，凑满配额过关。',
  '2. 隐身：按数字 1-5 把肤色变得与脚下地块同色，虫子和老鹰都看不见你。',
  '3. 变色有 0.25 秒冷却；移动不会自动变色，跨进新地块要尽快补按对应数字。',
  '4. 肤色与地块不符时会暴露：视野圈内的虫子会快速逃窜，先隐身再贴近。',
  '5. 老鹰：红色预警带亮 1 秒后影子扫过，被罩住且暴露就扣 1 命，共 3 命。',
  '6. 技巧：预警时站定保持同色最安全；逃窜的虫子逼到墙角最好抓。',
  '7. 按键：方向移动 · 1-5 变色 · 空格吃虫 · P 暂停 · R 重开 · H 说明。',
]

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
   * 根据逻辑状态解析显式渲染阶段。
   * @param state - 对局状态。
   * @returns 当前渲染阶段。
   */
export function resolveRenderPhase(state: ChameleonState): RenderPhase {
  if (state.paused && state.phase === 'playing') return 'paused'
  if (state.phase === 'win') return 'win'
  if (state.phase === 'over') return 'over'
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

/** 老鹰状态文案：休整显示秒数倒计时，预警 / 扫掠显示固定字样（宽度稳定）。 */
function hawkLabel(state: ChameleonState): string {
  if (state.hawk.phase === 'warning') return '预警'
  if (state.hawk.phase === 'sweep') return '扫掠'
  return Math.max(0, Math.ceil(state.hawk.nextIn)) + 's'
}

/** 顶部 HUD：左五项 + 右锚得分（同一水平带文本净距均 >= 20px）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: ChameleonState): void {
  drawCard(ctx, HUD_RECT, 9)
  const y = 32
  hudPair(ctx, 20, y, '关卡', (state.level + 1) + '/' + LEVEL_COUNT, 'left', THEME.text)
  hudPair(ctx, 110, y, '已吃', state.eaten + '/' + quotaFor(state.level), 'left', accent(2))
  hudPair(ctx, 200, y, '命', String(state.lives), 'left', state.lives <= 1 ? THEME.bad : THEME.good)
  hudPair(ctx, 265, y, '鹰', hawkLabel(state), 'left', state.hawk.phase === 'idle' ? THEME.textMuted : THEME.bad)
  hudPair(ctx, 350, y, '状态', isHidden(state) ? '隐身' : '暴露', 'left', isHidden(state) ? THEME.good : THEME.bad)
  hudPair(ctx, 548, y, '得分', String(state.score), 'right', THEME.gold)
}

/** 花园地块：按肤色索引取强调色、压暗成色块；脚下地块描白框高亮。 */
function drawBoard(ctx: CanvasRenderingContext2D, state: ChameleonState): void {
  drawCard(ctx, BOARD_RECT, 10)
  for (let r = 0; r < GRID_H; r += 1) {
    for (let c = 0; c < GRID_W; c += 1) {
      const color = state.tiles[r]![c]!
      const x = BOARD_RECT.x + c * TILE
      const y = BOARD_RECT.y + r * TILE
      roundRectPath(ctx, x + 1, y + 1, TILE - 2, TILE - 2, 5)
      ctx.globalAlpha = 0.32
      ctx.fillStyle = accent(color)
      ctx.fill()
      ctx.globalAlpha = 1
    }
  }
  const col = Math.min(GRID_W - 1, Math.max(0, Math.floor(state.chameleon.x)))
  const row = Math.min(GRID_H - 1, Math.max(0, Math.floor(state.chameleon.y)))
  ctx.strokeStyle = 'rgba(226,226,238,0.55)'
  ctx.lineWidth = 1.5
  roundRectPath(ctx, BOARD_RECT.x + col * TILE + 1, BOARD_RECT.y + row * TILE + 1, TILE - 2, TILE - 2, 5)
  ctx.stroke()
  ctx.lineWidth = 1
}

/** 虫子：身体 + 腿 + 触角；暴露时才画视野圈；逃窜时拖速度线并亮叹号。 */
function drawBugs(ctx: CanvasRenderingContext2D, state: ChameleonState): void {
  const exposed = !isHidden(state)
  for (const bug of state.bugs) {
    const px = BOARD_RECT.x + bug.x * TILE
    const py = BOARD_RECT.y + bug.y * TILE
    const ax = Math.cos(bug.angle)
    const ay = Math.sin(bug.angle)
    if (exposed) {
      // 只有暴露时才提示视野圈：隐身时虫子根本看不见你。
      ctx.setLineDash([4, 4])
      ctx.strokeStyle = 'rgba(247,118,142,0.30)'
      ctx.beginPath()
      ctx.arc(px, py, bug.vision * TILE, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
    }
    if (bug.fleeing) {
      ctx.strokeStyle = 'rgba(247,118,142,0.40)'
      ctx.beginPath()
      ctx.moveTo(px - ax * 12, py - ay * 12)
      ctx.lineTo(px - ax * 20, py - ay * 20)
      ctx.stroke()
    }
    // 四条小腿：垂直于朝向各伸出两条。
    ctx.strokeStyle = bug.fleeing ? '#f7768e' : '#22222f'
    ctx.lineWidth = 1.5
    for (const side of [-1, 1]) {
      for (const along of [-3, 3]) {
        const bx = px + ax * along - ay * 4 * side
        const by = py + ay * along + ax * 4 * side
        ctx.beginPath()
        ctx.moveTo(bx, by)
        ctx.lineTo(bx - ay * 4 * side * 1.6, by + ax * 4 * side * 1.6)
        ctx.stroke()
      }
    }
    ctx.lineWidth = 1
    // 身体与头。
    ctx.fillStyle = bug.fleeing ? '#5a3542' : '#3b3b50'
    ctx.beginPath()
    ctx.ellipse(px, py, 7, 4.6, bug.angle, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = bug.fleeing ? '#f7768e' : '#565670'
    ctx.beginPath()
    ctx.arc(px + ax * 6.5, py + ay * 6.5, 2.6, 0, Math.PI * 2)
    ctx.fill()
    if (bug.fleeing) {
      ctx.fillStyle = THEME.bad
      ctx.font = 'bold 11px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('!', px, py - 10)
    }
  }
}

/** 老鹰：预警带（红虚线框、文案、越临近越亮）与扫掠影子（阴影 + 鸟影）。 */
function drawHawk(ctx: CanvasRenderingContext2D, state: ChameleonState): void {
  const hawk = state.hawk
  if (hawk.phase === 'idle') return
  const bandY = BOARD_RECT.y + hawk.bandRow * TILE
  const bandH = hawk.bandRows * TILE
  if (hawk.phase === 'warning') {
    const urgency = 1 - hawk.t / WARNING_SECONDS
    ctx.fillStyle = 'rgba(247,118,142,' + (0.05 + 0.13 * urgency).toFixed(3) + ')'
    ctx.fillRect(BOARD_RECT.x, bandY, BOARD_RECT.w, bandH)
    ctx.setLineDash([6, 4])
    ctx.strokeStyle = THEME.bad
    ctx.lineWidth = 2
    ctx.strokeRect(BOARD_RECT.x + 1, bandY + 1, BOARD_RECT.w - 2, bandH - 2)
    ctx.setLineDash([])
    ctx.lineWidth = 1
    ctx.fillStyle = THEME.bad
    ctx.font = 'bold 13px system-ui, sans-serif'
    ctx.textAlign = 'left'
    ctx.fillText('老鹰预警！变色或离开这条带', BOARD_RECT.x + 10, bandY + 18)
    return
  }
  // 扫掠：深色影子横穿预警带，带缘保持红色虚线。
  const shadowX = BOARD_RECT.x + hawk.x * TILE
  const halfW = (hawk.width * TILE) / 2
  ctx.fillStyle = 'rgba(6,6,12,0.55)'
  roundRectPath(ctx, shadowX - halfW, bandY, hawk.width * TILE, bandH, 12)
  ctx.fill()
  ctx.strokeStyle = 'rgba(247,118,142,0.50)'
  ctx.setLineDash([6, 4])
  ctx.strokeRect(BOARD_RECT.x + 1, bandY + 1, BOARD_RECT.w - 2, bandH - 2)
  ctx.setLineDash([])
  // 鸟影：两翼弧线滑过带中央。
  const cy = bandY + bandH / 2
  ctx.fillStyle = 'rgba(10,10,18,0.75)'
  ctx.beginPath()
  ctx.moveTo(shadowX - 26, cy - 10)
  ctx.quadraticCurveTo(shadowX - 4, cy + 2, shadowX, cy)
  ctx.quadraticCurveTo(shadowX + 4, cy + 2, shadowX + 26, cy - 10)
  ctx.quadraticCurveTo(shadowX + 4, cy + 8, shadowX, cy + 9)
  ctx.quadraticCurveTo(shadowX - 4, cy + 8, shadowX - 26, cy - 10)
  ctx.closePath()
  ctx.fill()
}

/** 变色龙：卷尾 + 椭圆身体 + 头眼 + 短腿；同色绿光环，异色红叹号。 */
function drawChameleon(ctx: CanvasRenderingContext2D, state: ChameleonState): void {
  const ch = state.chameleon
  const px = BOARD_RECT.x + ch.x * TILE
  const py = BOARD_RECT.y + ch.y * TILE
  const hidden = isHidden(state)
  const body = accent(ch.skin)
  if (hidden) {
    // 同色隐身：绿色虚线光环 + 微光。
    glow(ctx, THEME.good, 10)
    ctx.strokeStyle = 'rgba(158,206,106,0.55)'
    ctx.setLineDash([3, 5])
    ctx.beginPath()
    ctx.arc(px, py, 15, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    noGlow(ctx)
  }
  // 卷尾巴。
  ctx.strokeStyle = body
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(px - 13, py, 5, Math.PI * 0.5, Math.PI * 1.6)
  ctx.stroke()
  ctx.lineWidth = 1
  // 身体与背脊纹。
  glow(ctx, body, 6)
  ctx.fillStyle = body
  ctx.beginPath()
  ctx.ellipse(px, py, 12, 7.5, 0, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)
  ctx.strokeStyle = 'rgba(21,21,27,0.45)'
  ctx.beginPath()
  ctx.moveTo(px - 9, py)
  ctx.lineTo(px + 7, py)
  ctx.stroke()
  // 头与眼睛。
  ctx.fillStyle = body
  ctx.beginPath()
  ctx.arc(px + 12, py - 2, 5.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#15151b'
  ctx.beginPath()
  ctx.arc(px + 14, py - 3, 1.8, 0, Math.PI * 2)
  ctx.fill()
  // 四条短腿。
  ctx.strokeStyle = body
  ctx.lineWidth = 2.5
  for (const leg of [-6, 5]) {
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.moveTo(px + leg, py + side * 4)
      ctx.lineTo(px + leg - side * 2, py + side * 8)
      ctx.stroke()
    }
  }
  ctx.lineWidth = 1
  if (!hidden) {
    // 暴露警示：异色时头顶红色叹号。
    glow(ctx, THEME.bad, 6)
    ctx.fillStyle = THEME.bad
    ctx.font = 'bold 13px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('!', px, py - 16)
    noGlow(ctx)
  }
}

/** 关卡横幅（棋盘上方居中，短暂显示）。 */
function drawBanner(ctx: CanvasRenderingContext2D, state: ChameleonState): void {
  if (state.bannerTimer <= 0) return
  ctx.textAlign = 'center'
  ctx.font = 'bold 24px system-ui, sans-serif'
  ctx.fillStyle = THEME.gold
  ctx.globalAlpha = Math.min(1, state.bannerTimer)
  ctx.fillText(state.banner, VIEW_W / 2, 88)
  ctx.globalAlpha = 1
}

/** 底部状态栏：左动态提示（限宽防碰）+ 右锚快捷键（净距 >= 20px）。 */
function drawStatusBar(ctx: CanvasRenderingContext2D, state: ChameleonState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 16
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const hit = state.noticeTimer > 0 && state.notice === '被老鹰盯上了！-1 命'
  ctx.fillStyle = hit ? THEME.bad : state.noticeTimer > 0 ? THEME.text : THEME.textMuted
  const text = state.noticeTimer > 0 ? state.notice : '同色即隐身：按数字键把肤色变成脚下地块的颜色'
  ctx.fillText(text, STATUS_RECT.x + 12, y, 300)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('方向移动 · 1-5 变色 · 空格吃虫 · H 说明', STATUS_RECT.x + STATUS_RECT.w - 12, y)
}

/** 肤色键位卡：1-5 色块、当前肤色高亮、规则提示三行与本关进度条。 */
function drawLegend(ctx: CanvasRenderingContext2D, state: ChameleonState): void {
  drawCard(ctx, LEGEND_RECT, 10)
  const lx = LEGEND_RECT.x
  ctx.textAlign = 'left'
  ctx.font = 'bold 12px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('肤色 · 数字键', lx + 12, LEGEND_RECT.y + 24)
  const count = colorCountFor(state.level)
  for (let i = 0; i < 5; i += 1) {
    const y = LEGEND_RECT.y + 46 + i * 30
    const usable = i < count
    const current = i === state.chameleon.skin
    roundRectPath(ctx, lx + 12, y - 12, 20, 20, 5)
    ctx.fillStyle = usable ? accent(i) : '#26262f'
    ctx.fill()
    ctx.strokeStyle = current ? THEME.text : THEME.panelEdge
    ctx.lineWidth = current ? 2 : 1
    ctx.stroke()
    ctx.lineWidth = 1
    ctx.font = 'bold 13px system-ui, sans-serif'
    ctx.fillStyle = usable ? (current ? THEME.text : THEME.textMuted) : '#3f3f4d'
    ctx.fillText(String(i + 1), lx + 42, y + 4)
    if (current) {
      ctx.font = '600 11px system-ui, sans-serif'
      ctx.fillStyle = accent(2)
      ctx.fillText('当前', lx + 66, y + 4)
    }
  }
  const divY = LEGEND_RECT.y + 46 + 5 * 30 + 4
  ctx.strokeStyle = THEME.panelEdge
  ctx.beginPath()
  ctx.moveTo(lx + 12, divY)
  ctx.lineTo(lx + LEGEND_RECT.w - 12, divY)
  ctx.stroke()
  ctx.font = '500 11px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('同色＝隐身', lx + 12, divY + 20)
  ctx.fillText('异色会被虫子发现', lx + 12, divY + 40)
  ctx.fillText('老鹰只抓异色', lx + 12, divY + 60)
  const quota = quotaFor(state.level)
  ctx.font = '600 11px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('本关进度 ' + state.eaten + '/' + quota, lx + 12, divY + 84)
  const trackY = divY + 92
  roundRectPath(ctx, lx + 12, trackY, 100, 8, 4)
  ctx.fillStyle = '#26262f'
  ctx.fill()
  const ratio = quota === 0 ? 0 : Math.min(1, state.eaten / quota)
  if (ratio > 0) {
    roundRectPath(ctx, lx + 12, trackY, Math.max(8, 100 * ratio), 8, 4)
    ctx.fillStyle = accent(2)
    ctx.fill()
  }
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
  ctx.fillText(HELP_LINES[0]!, VIEW_W / 2, HELP_PANEL.y + 34)
  ctx.textAlign = 'left'
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  for (let i = 1; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 24, HELP_PANEL.y + 42 + i * 36, HELP_PANEL.w - 48)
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
   * 渲染变色龙完整一帧。
   * 绘制顺序：背景 → HUD → 棋盘 → 肤色键位卡 → 虫子 → 老鹰 → 变色龙 →
   * 横幅 → 状态栏 → 按显式阶段分支（playing / paused / win / over）绘制
   * 遮罩 → 最末尾绘制帮助面板（help 分支）与 60x24「说明」按钮。
   * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
   * @param state - 当前纯逻辑状态（含 paused / helpOpen 渲染标记）。
   */
export function renderChameleon(ctx: CanvasRenderingContext2D, state: ChameleonState): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawBoard(ctx, state)
  drawLegend(ctx, state)
  drawBugs(ctx, state)
  drawHawk(ctx, state)
  drawChameleon(ctx, state)
  drawBanner(ctx, state)
  drawStatusBar(ctx, state)

  // 显式状态渲染分派：每个对局阶段独立分支。
  const phase = resolveRenderPhase(state)
  if (phase === 'playing') {
    // 潜行进行中：完整花园，无遮罩。
  } else if (phase === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续潜行 · R 重开')
  } else if (phase === 'win') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '伪装大师',
      '五关虫子全部吃满 · 总分 ' + state.score + ' · 按 R 或点击再来一轮',
      THEME.gold,
    )
  } else if (phase === 'over') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '被捕食了',
      '第 ' + (state.level + 1) + ' 关 · 总分 ' + state.score + ' · 按 R 或点击重来',
      THEME.bad,
    )
  }

  // 最末尾层：帮助面板（help 分支）与 60x24 说明按钮，永远位于最上层。
  if (state.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, state.helpOpen)
}
