/**
 * 蜂巢连线（Hive Match）canvas 渲染：尖顶六边形蜂巢（轴坐标 → 像素中
 * 心：x = √3·R·(q + r/2)，y = 1.5·R·r，自洽的尖顶朝上布局）。纯绘制
 * + 命中导出（index.ts 用同一份几何做点击命中，杜绝绘制与命中错位）。
 * 说明按钮与帮助面板画在整个渲染函数的最末尾，保证盖在棋盘与 overlay
 * 之上；渲染按状态的阶段字段（进行 / 暂停 / 过关横幅 / 胜负）显式分
 * 支，任何状态都有画面。
 */
import { THEME, accent, glow, noGlow, roundRectPath, drawBackground, drawOverlay, hudPair } from '../theme.ts'
import { COLS, ROWS, type Cell, type HiveMatchState } from './engine.ts'

/** 逻辑画布尺寸（自适应交给 fitCanvas 变换）。 */
export const VIEW_W = 500
export const VIEW_H = 400

/** 六边形外接圆半径（尖顶朝上）。 */
export const HEX_R = 26
/** 棋盘左上原点（第 0 格中心）。 */
export const BOARD_X = 25
export const BOARD_Y = 64

/** 轴坐标 → 像素中心（尖顶六边形，与命中共用同一公式）。 */
export function hexCenter(q: number, r: number): { x: number, y: number } {
  return {
    x: BOARD_X + Math.sqrt(3) * HEX_R * (q + r / 2),
    y: BOARD_Y + 1.5 * HEX_R * r,
  }
}

/**
 * 像素 → 最近轴坐标（立方取整），棋盘外或超过半径返回 null。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 命中的单元格，未命中返回 null。
 */
export function cellAt(x: number, y: number): Cell | null {
  // 先换算到以棋盘原点为中心的分数轴坐标。
  const fx = x - BOARD_X
  const fy = y - BOARD_Y
  const fracQ = (Math.sqrt(3) / 3 * fx - 1 / 3 * fy) / HEX_R
  const fracR = (2 / 3 * fy) / HEX_R
  // 立方取整：三个坐标同时四舍五入后修复总和不等的最大残差。
  let q = Math.round(fracQ)
  let r = Math.round(fracR)
  const s = Math.round(-fracQ - fracR)
  const dq = Math.abs(q - fracQ)
  const dr = Math.abs(r - fracR)
  const ds = Math.abs(s - (-fracQ - fracR))
  if (dq > dr && dq > ds) q = -r - s
  else if (dr > ds) r = -q - s
  if (q < 0 || q >= COLS || r < 0 || r >= ROWS) return null
  const center = hexCenter(q, r)
  if (Math.hypot(x - center.x, y - center.y) > HEX_R) return null
  return { q, r }
}

/** 渲染选项：时间、选中格、横幅、暂停、帮助面板、粒子。 */
export interface RenderOptions {
  /** 毫秒时间戳（选中格呼吸动画）。 */
  t: number
  /** 跨关累计总分（挂载层维护；与 state.score 相加即玩家视角总分）。 */
  totalScore: number
  /** 选中的单元格（null 无）。 */
  selected: Cell | null
  /** 悬停高亮格（null 无）。 */
  hover: Cell | null
  /** 过关横幅文案（null 无，短暂展示）。 */
  banner: string | null
  /** 是否暂停。 */
  paused: boolean
  /** 说明面板是否展开。 */
  helpOpen: boolean
}

/** 一个矩形（逻辑坐标）。 */
export interface Rect { x: number, y: number, w: number, h: number }

/** 说明按钮矩形（60×24，右下角）。 */
export const HELP_BUTTON: Rect = { x: VIEW_W - 84, y: VIEW_H - 38, w: 60, h: 24 }

/** 说明按钮是否被点中。 */
export function helpButtonHit(x: number, y: number): boolean {
  return x >= HELP_BUTTON.x && x < HELP_BUTTON.x + HELP_BUTTON.w
    && y >= HELP_BUTTON.y && y < HELP_BUTTON.y + HELP_BUTTON.h
}

/**
 * 整幅渲染：背景 → HUD → 蜂巢棋盘 → 底部提示 → 粒子 → 暂停 / 过关
 * 横幅 / 胜负 overlay → 说明按钮 → 帮助面板（最后两步永远最上层）。
 * @param ctx - 2d 上下文。
 * @param state - 对局状态。
 * @param opts - 渲染选项。
 * @param particles - 可选粒子系统（结算爆点）。
 * @param dtMs - 粒子步进毫秒。
 */
export function renderHexMatch(
  ctx: CanvasRenderingContext2D,
  state: HiveMatchState,
  opts: RenderOptions,
  particles?: { tick(ctx: CanvasRenderingContext2D, dtMs: number): void },
  dtMs = 16,
): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  ctx.textBaseline = 'alphabetic'

  // HUD：左起「关卡 / 分数 / 连锁」固定锚点，右端「步数」右对齐锚点，
  // 数字变化只向右生长或贴右收缩，不推动其它元素。
  hudPair(ctx, 24, 26, '关卡', state.level + '/' + 5)
  hudPair(ctx, 130, 26, '分数', state.score + '/' + state.target)
  hudPair(ctx, 250, 26, '连锁', '×' + Math.max(1, Math.min(state.chain, 8)))
  hudPair(ctx, VIEW_W - 24, 26, '步数', String(Math.max(0, state.steps)), 'right',
    state.steps <= 3 ? THEME.bad : THEME.text)

  drawBoard(ctx, state, opts)

  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('点相邻两块交换凑三连 · R 重开 P 暂停 H 说明', 24, VIEW_H - 18)

  particles?.tick(ctx, dtMs)

  if (opts.paused) {
    drawOverlay(ctx, VIEW_W, VIEW_H, '暂停', '按 P 继续', THEME.gold)
  } else if (state.over === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '通关', '五关全达成 · 按 R 再来一局', THEME.good)
  } else if (state.over === 'lose') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '失败', '步数耗尽未达标 · 按 R 重开', THEME.bad)
  } else if (opts.banner !== null) {
    drawOverlay(ctx, VIEW_W, VIEW_H, '过关', opts.banner, THEME.good)
  }

  drawHelpButton(ctx, opts.helpOpen)
  if (opts.helpOpen) drawHelpPanel(ctx)
}

/** 画整张蜂巢棋盘与全部色块、选中 / 悬停高亮。 */
function drawBoard(ctx: CanvasRenderingContext2D, state: HiveMatchState, opts: RenderOptions): void {
  for (let r = 0; r < ROWS; r += 1) {
    for (let q = 0; q < COLS; q += 1) {
      const c = hexCenter(q, r)
      hexPath(ctx, c.x, c.y, HEX_R - 2)
      ctx.fillStyle = THEME.panel
      ctx.fill()
      ctx.strokeStyle = THEME.panelEdge
      ctx.lineWidth = 1
      ctx.stroke()
    }
  }
  for (let r = 0; r < ROWS; r += 1) {
    for (let q = 0; q < COLS; q += 1) {
      const color = state.grid[r]![q]!
      if (color === 0) continue
      const c = hexCenter(q, r)
      const selected = opts.selected !== null && opts.selected.q === q && opts.selected.r === r
      const hovered = opts.hover !== null && opts.hover.q === q && opts.hover.r === r
      drawBlock(ctx, c.x, c.y, color, selected, hovered, opts.t)
    }
  }
}

/** 画一个彩色六边形块（选中呼吸发光、悬停描边）。 */
function drawBlock(ctx: CanvasRenderingContext2D, x: number, y: number, color: number, selected: boolean, hovered: boolean, t: number): void {
  const fill = accent(color - 1)
  const pulse = selected ? 1 + 0.06 * Math.sin(t / 160) : 1
  hexPath(ctx, x, y, (HEX_R - 6) * pulse)
  ctx.fillStyle = fill
  if (selected) glow(ctx, fill, 14)
  else if (hovered) glow(ctx, fill, 8)
  ctx.fill()
  noGlow(ctx)
  ctx.strokeStyle = selected || hovered ? THEME.text : 'rgba(21,21,27,0.55)'
  ctx.lineWidth = selected ? 2 : 1
  ctx.stroke()
}

/** 尖顶六边形路径。 */
function hexPath(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  ctx.beginPath()
  for (let i = 0; i < 6; i += 1) {
    const a = Math.PI / 180 * (60 * i - 90)
    const px = x + radius * Math.cos(a)
    const py = y + radius * Math.sin(a)
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
}

/** 说明按钮（渲染末尾、最上层）。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, open: boolean): void {
  roundRectPath(ctx, HELP_BUTTON.x, HELP_BUTTON.y, HELP_BUTTON.w, HELP_BUTTON.h, 6)
  ctx.fillStyle = open ? accent(0) : THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = open ? '#15151b' : THEME.text
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(open ? '关闭' : '说明', HELP_BUTTON.x + HELP_BUTTON.w / 2, HELP_BUTTON.y + 16)
}

const HELP_LINES = [
  '7×7 蜂巢棋盘：每格一块彩色六边形，共 5 色。',
  '点击一块选中，再点它的相邻块（六向邻居）交换。',
  '任一轴向直线凑满 3 个同色即消除得分。',
  '消除数 ×10 计分，连锁翻倍（×2、×4、×8…）。',
  '空格由上方沿左上 / 右上两条轴补落，顶部随机补新块。',
  '交换未能消除会弹回，且不消耗步数。',
  '每关有目标分与步数上限：达标过关，步数耗尽判负。',
  '共 5 关，目标递增；R 重开 · P 暂停 · H 本说明。',
]

/** 帮助面板（渲染最末尾、盖在一切之上，任何阶段可开合）。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  const w = 420
  const h = 310
  const x = (VIEW_W - w) / 2
  const y = (VIEW_H - h) / 2
  roundRectPath(ctx, x, y, w, h, 10)
  ctx.fillStyle = 'rgba(20,20,30,0.96)'
  ctx.fill()
  ctx.strokeStyle = accent(0)
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 20px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('蜂巢连线 规则说明', VIEW_W / 2, y + 38)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, x + 26, y + 76 + i * 27)
  }
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('点右下角「说明」或按 H 关闭 · 暂停时也能看', VIEW_W / 2, y + h - 16)
}
