/**
 * 松鼠藏坚果（squirrel）纯 Canvas 渲染层：俯视网格草地。
 * 顶部 HUD（关卡、阶段、已埋、已吃、饥饿条、右锚时间）与右上角 60x24
 * 「说明」按钮；中部草地上按格绘制草地、树木、老橡树树洞（家）、秋天
 * 可见的散落坚果与土堆、松鼠；冬天整片盖雪并飘雪，土堆一律不画；阶段
 * 横幅「秋」「冬」居中淡出；底部状态栏左提示 + 右锚快捷键。渲染末尾按
 * 显式阶段分支（autumn / winter / win / over / paused）绘制遮罩，最末尾
 * 绘制帮助面板与「说明」按钮。本模块纯绘制，不修改游戏逻辑状态。
 */
import { THEME, accent, drawBackground, drawOverlay, glow, hudPair, noGlow, roundRectPath, type ParticleSystem } from '../theme.ts'
import { LEVEL_COUNT, VIEW_H, VIEW_W, type SquirrelState } from './engine.ts'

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

/** 顶部 HUD 面板矩形（16..556 x 10..44）。 */
export const HUD_RECT: Rect = { x: 16, y: 10, w: 540, h: 34 }
/** 右上角 60x24 说明按钮矩形（568..628 x 15..39，与 HUD 间距 12px）。 */
export const HELP_RECT: Rect = { x: 568, y: 15, w: 60, h: 24 }
/** 中部草地板矩形（16..624 x 54..382）。 */
export const BOARD_RECT: Rect = { x: 16, y: 54, w: 608, h: 328 }
/** 底部状态栏矩形（16..624 x 392..424）。 */
export const STATUS_RECT: Rect = { x: 16, y: 392, w: 608, h: 32 }
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，90..550 x 70..330）。 */
export const HELP_PANEL: Rect = { x: 90, y: 70, w: 460, h: 260 }

/** 单格最大显示尺寸（px）。 */
const MAX_CELL = 48
/** 草地板内边距（px）。 */
const BOARD_PAD = 12

/** 网格在画布中的几何布局。 */
export interface GridLayout {
  /** 网格左上角 x。 */
  ox: number
  /** 网格左上角 y。 */
  oy: number
  /** 单格边长（px）。 */
  cell: number
}

/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'autumn' | 'winter' | 'win' | 'over' | 'paused'

/** 渲染所需的视图状态（由 index.ts 维护）。 */
export interface SquirrelView {
  /** 是否暂停。 */
  paused: boolean
  /** 帮助面板是否展开。 */
  helpOpen: boolean
  /** 粒子池（埋藏、挖到坚果的特效）。 */
  particles: ParticleSystem
  /** 累计渲染毫秒数（驱动雪花与横幅脉动）。 */
  clockMs: number
  /** 距上一帧毫秒数（驱动粒子）。 */
  dtMs: number
}

/** 帮助面板完整文案（共 8 行：1 行 16px 标题 + 7 行 15px 规则）。 */
const HELP_LINES: readonly string[] = [
  '松鼠藏坚果 · 规则与技巧',
  '1. 秋天（限时）：走格捡坚果，一次只能带一颗，空格埋成土堆。',
  '2. 入冬前埋够配额；埋得集中、离家近，冬天更好找。',
  '3. 冬天：大雪盖住一切，土堆看不见，饥饿条持续下降。',
  '4. 空格挖脚下：有土堆就吃坚果回满饥饿，空挖白白费时。',
  '5. 吃完全部埋下的坚果后，回到左下角老橡树树洞过关。',
  '6. 挖掘中不能移动；空挖越多，过关记忆奖励越少。',
  '7. WASD / 方向键移动 · 空格埋/挖 · P 暂停 · R 重开 · H 说明',
]

/** 草地两种交替底色、网格线、树冠、树干、坚果、土堆与家洞颜色。 */
const GRASS_A = '#4f7f3f'
const GRASS_B = '#578946'
const GRASS_WINTER_A = '#dfe6ee'
const GRASS_WINTER_B = '#d3dce6'
const GRID_LINE = 'rgba(0,0,0,0.12)'
const CANOPY = '#2f6b3a'
const CANOPY_LIGHT = '#4a8f4f'
const TRUNK = '#6b4a2b'
const HOME_HOLE = '#2a1a0e'
const NUT_COLOR = '#a0662e'
const NUT_LIGHT = '#d09a5a'
const MOUND = '#7a5230'
const FUR = '#c9662a'
const FUR_DARK = '#8f4416'
const BELLY = '#f0d2a8'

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
 * 计算当前关卡网格在 BOARD_RECT 内的居中布局。
 * @param cols - 列数。
 * @param rows - 行数。
 * @returns 网格左上角与单格尺寸。
 */
export function gridLayout(cols: number, rows: number): GridLayout {
  const innerW = BOARD_RECT.w - BOARD_PAD * 2
  const innerH = BOARD_RECT.h - BOARD_PAD * 2
  const cell = Math.min(MAX_CELL, Math.floor(Math.min(innerW / cols, innerH / rows)))
  return {
    ox: Math.floor(BOARD_RECT.x + (BOARD_RECT.w - cell * cols) / 2),
    oy: Math.floor(BOARD_RECT.y + (BOARD_RECT.h - cell * rows) / 2),
    cell,
  }
}

/**
 * 根据逻辑状态与暂停标志解析显式渲染阶段。
 * @param state - 对局状态。
 * @param view - 视图状态。
 * @returns 当前渲染阶段。
 */
export function resolveRenderPhase(state: SquirrelState, view: SquirrelView): RenderPhase {
  if (view.paused) return 'paused'
  if (state.phase === 'win') return 'win'
  if (state.phase === 'over' || state.over) return 'over'
  if (state.phase === 'winter') return 'winter'
  return 'autumn'
}

/** 将秒数格式化为等宽分秒文本（如 01:45）。 */
function formatTime(sec: number): string {
  const whole = Math.max(0, Math.ceil(sec))
  const m = Math.floor(whole / 60)
  const s = whole % 60
  const mm = m < 10 ? '0' + m : String(m)
  const ss = s < 10 ? '0' + s : String(s)
  return mm + ':' + ss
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

/** 顶部 HUD：左侧四项 + 饥饿条 + 右锚时间（同水平带文字净距均 >= 28px）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: SquirrelState): void {
  drawCard(ctx, HUD_RECT, 9)
  const y = 31
  const winter = state.phase === 'winter' || state.phase === 'over' && state.failReason === 'starve'
  hudPair(ctx, 24, y, '关卡', state.level + 1 + '/' + LEVEL_COUNT, 'left', THEME.text)
  hudPair(ctx, 110, y, '阶段', state.phase === 'win' ? '通关' : (winter ? '冬' : '秋'), 'left', winter ? accent(5) : THEME.gold)
  hudPair(ctx, 190, y, '已埋', state.buried + '/' + state.quota, 'left', accent(2))
  const eatColor = state.target > 0 && state.eaten >= state.target ? THEME.good : accent(0)
  hudPair(ctx, 270, y, '已吃', state.eaten + '/' + state.target, 'left', eatColor)

  // 饥饿条：标签右端 376，条 388..462，条内秒数文字居中 425。
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('饥饿', 350, y)
  const ratio = state.hungerLimit > 0 ? Math.min(1, Math.max(0, state.hunger / state.hungerLimit)) : 0
  const barColor = ratio > 0.5 ? THEME.good : (ratio > 0.25 ? THEME.gold : THEME.bad)
  const bx = 388
  const by = 19
  const bw = 74
  const bh = 14
  roundRectPath(ctx, bx, by, bw, bh, 5)
  ctx.fillStyle = '#12131c'
  ctx.fill()
  if (ratio > 0) {
    roundRectPath(ctx, bx, by, Math.max(5, bw * ratio), bh, 5)
    ctx.fillStyle = barColor
    ctx.fill()
  }
  roundRectPath(ctx, bx, by, bw, bh, 5)
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.fillStyle = '#15151b'
  ctx.font = '700 11px system-ui, sans-serif'
  ctx.fillText(String(Math.ceil(state.hunger)) + 's', bx + bw / 2, by + 11)

  const timeColor = state.clock <= 15 ? THEME.bad : (state.clock <= 30 ? THEME.gold : THEME.text)
  hudPair(ctx, 544, y, '时间', formatTime(state.clock), 'right', timeColor)
}

/** 绘制一棵树：树干 + 两层圆形树冠；家格多画一个树洞。 */
function drawTree(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, home: boolean): void {
  // 家(老橡树)比普通树大一号,树冠带金色光晕,树洞描边——在一片树里一眼认出。
  const r = s * (home ? 0.46 : 0.36)
 ctx.fillStyle = TRUNK
  ctx.fillRect(cx - s * (home ? 0.1 : 0.07), cy, s * (home ? 0.2 : 0.14), s * 0.34)
  glow(ctx, home ? THEME.gold : CANOPY, home ? 14 : 6)
 ctx.fillStyle = CANOPY
  ctx.beginPath()
  ctx.arc(cx, cy - r * 0.1, r, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)
  ctx.fillStyle = CANOPY_LIGHT
  ctx.beginPath()
  ctx.arc(cx - r * 0.3, cy - r * 0.4, r * 0.5, 0, Math.PI * 2)
  ctx.fill()
 if (home) {
   ctx.fillStyle = HOME_HOLE
   ctx.beginPath()
    ctx.ellipse(cx, cy + s * 0.22, s * 0.13, s * 0.16, 0, 0, Math.PI * 2)
   ctx.fill()
    ctx.strokeStyle = THEME.gold
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.lineWidth = 1
 }
}

/** 绘制松鼠：身体、肚皮、头、耳朵、大尾巴，按 face 朝向镜像。 */
function drawSquirrel(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, face: 1 | -1, carrying: boolean, busy: boolean): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(face, 1)
  const u = s / 32
  // 大尾巴在身后。
  ctx.fillStyle = FUR_DARK
  ctx.beginPath()
  ctx.ellipse(-11 * u, -6 * u, 6 * u, 10 * u, 0.5, 0, Math.PI * 2)
  ctx.fill()
  // 身体。
  glow(ctx, FUR, 6)
  ctx.fillStyle = FUR
  ctx.beginPath()
  ctx.ellipse(-2 * u, 2 * u, 9 * u, 6.5 * u, 0, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)
  ctx.fillStyle = BELLY
  ctx.beginPath()
  ctx.ellipse(0, 4 * u, 6 * u, 3.5 * u, 0, 0, Math.PI * 2)
  ctx.fill()
  // 头与耳朵。
  ctx.fillStyle = FUR
  ctx.beginPath()
  ctx.arc(7 * u, -3 * u, 5 * u, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(4 * u, -7 * u)
  ctx.lineTo(5 * u, -12 * u)
  ctx.lineTo(8 * u, -8 * u)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#1b1b22'
  ctx.beginPath()
  ctx.arc(9 * u, -4 * u, 1.2 * u, 0, Math.PI * 2)
  ctx.fill()
  // 嘴里叼着的坚果。
  if (carrying) {
    ctx.fillStyle = NUT_COLOR
    ctx.beginPath()
    ctx.ellipse(13 * u, -1 * u, 2.8 * u, 2.2 * u, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
  // 挖掘中：脚下转圈的小铲花。
  if (busy) {
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(cx, cy + s * 0.22, s * 0.2, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 1
  }
}

/** 绘制中部草地：交替草格、树、家、秋天坚果与土堆、松鼠；冬天盖雪。 */
function drawBoard(ctx: CanvasRenderingContext2D, state: SquirrelState, view: SquirrelView): void {
  drawCard(ctx, BOARD_RECT, 12)
  const lay = gridLayout(state.cols, state.rows)
  const s = lay.cell
  const winter = state.phase === 'winter'
  const gw = state.cols * s
  const gh = state.rows * s
  ctx.fillStyle = winter ? GRASS_WINTER_A : GRASS_A
  ctx.fillRect(lay.ox - 2, lay.oy - 2, gw + 4, gh + 4)

  for (let y = 0; y < state.rows; y += 1) {
    for (let x = 0; x < state.cols; x += 1) {
      const px = lay.ox + x * s
      const py = lay.oy + y * s
      const cell = state.grid[y]![x]!
      ctx.fillStyle = winter ? ((x + y) % 2 === 0 ? GRASS_WINTER_A : GRASS_WINTER_B) : ((x + y) % 2 === 0 ? GRASS_A : GRASS_B)
      ctx.fillRect(px, py, s, s)
      ctx.fillStyle = GRID_LINE
      ctx.fillRect(px, py, s, 1)
      ctx.fillRect(px, py, 1, s)
      if (cell.kind === 'tree') drawTree(ctx, px + s / 2, py + s * 0.3, s, false)
      else if (cell.kind === 'home') drawTree(ctx, px + s / 2, py + s * 0.3, s, true)
      // 土堆只在秋天可见：冬天雪盖一切。
      if (!winter && cell.mound) {
        ctx.fillStyle = MOUND
        ctx.beginPath()
        ctx.ellipse(px + s / 2, py + s * 0.62, s * 0.2, s * 0.12, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = NUT_LIGHT
        ctx.fillRect(px + s / 2 - s * 0.1, py + s * 0.58, s * 0.2, 1.5)
      }
      if (cell.nut) {
        ctx.fillStyle = NUT_COLOR
        ctx.beginPath()
        ctx.ellipse(px + s / 2, py + s / 2, s * 0.16, s * 0.12, 0.4, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = NUT_LIGHT
        ctx.beginPath()
        ctx.ellipse(px + s / 2 - s * 0.05, py + s / 2 - s * 0.03, s * 0.05, s * 0.04, 0.4, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  // 冬天雪幕：半透明白 + 按时间飘落的雪花。
  if (winter) {
    ctx.fillStyle = 'rgba(235,242,250,0.55)'
    ctx.fillRect(lay.ox - 2, lay.oy - 2, gw + 4, gh + 4)
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    for (let i = 0; i < 40; i += 1) {
      const speed = 18 + (i % 5) * 6
      const fy = ((view.clockMs * 0.001 * speed + i * 37) % (gh + 20)) - 10
      const fx = lay.ox + ((i * 97 + Math.sin(view.clockMs * 0.001 + i) * 12) % gw + gw) % gw
      ctx.fillRect(fx, lay.oy + fy, 2.5, 2.5)
    }
  }

  // 松鼠永远画在最上层，冬天可见。
  const sq = state.squirrel
  drawSquirrel(ctx, lay.ox + sq.x * s + s / 2, lay.oy + sq.y * s + s / 2, s, sq.face, sq.carrying, state.busy > 0)

  // 家(老橡树树洞)指引:秋天常驻小「家」标签让人认出起点;
  // 冬天吃满坚果后改为金色跳动箭头 + 大「家」字——该回家了。
  const hx = lay.ox + state.home.x * s + s / 2
  const hy = lay.oy + state.home.y * s
  const goHome = winter && state.eaten >= state.target && state.phase === 'winter'
  if (goHome) {
    const bob = Math.sin(view.clockMs * 0.008) * 4
    const ay = hy - 6 + bob
    ctx.fillStyle = THEME.gold
    glow(ctx, THEME.gold, 10)
    ctx.beginPath()
    ctx.moveTo(hx, ay + 10)
    ctx.lineTo(hx - 9, ay - 2)
    ctx.lineTo(hx + 9, ay - 2)
    ctx.closePath()
    ctx.fill()
    noGlow(ctx)
    ctx.font = 'bold 16px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('家', hx, ay - 8)
  } else {
    ctx.font = '600 12px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = THEME.gold
    ctx.fillText('家', hx, hy - 4)
  }

  // 阶段横幅：居中大字「秋」/「冬」，随 bannerTimer 淡出。
  if (state.bannerTimer > 0 && !view.paused && state.phase !== 'over' && state.phase !== 'win') {
    const alpha = Math.min(1, state.bannerTimer)
    ctx.globalAlpha = alpha * 0.9
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 48px system-ui, sans-serif'
    ctx.fillStyle = winter ? '#eaf2ff' : THEME.gold
    glow(ctx, winter ? accent(5) : THEME.gold, 16)
    ctx.fillText(state.banner, lay.ox + gw / 2, lay.oy + gh / 2)
    noGlow(ctx)
    ctx.textBaseline = 'alphabetic'
    ctx.globalAlpha = 1
  }
}

/** 底部状态栏：左动态提示（限宽防碰）+ 右锚快捷键（净距 >= 20px）。 */
function drawStatusBar(ctx: CanvasRenderingContext2D, state: SquirrelState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 21
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = state.noticeTimer > 0 ? THEME.text : THEME.textMuted
  ctx.fillText(state.noticeTimer > 0 ? state.notice : (state.phase === 'winter' ? '凭记忆挖回坚果，吃满后回树洞' : '捡起坚果，空格埋下'), STATUS_RECT.x + 12, y, 220)

  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('空格 埋/挖 · P 暂停 · R 重开 · H 说明', STATUS_RECT.x + STATUS_RECT.w - 12, y)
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
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 20, HELP_PANEL.y + 58 + (i - 1) * 28, HELP_PANEL.w - 40)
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
 * 渲染松鼠藏坚果完整一帧。
 * 绘制顺序：背景 → HUD → 草地 → 底部状态栏 → 粒子 → 按显式阶段分支
 * （autumn / winter / win / over / paused）绘制遮罩 → 最末尾绘制帮助
 * 面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图与动画状态。
 */
export function renderSquirrel(ctx: CanvasRenderingContext2D, state: SquirrelState, view: SquirrelView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawBoard(ctx, state, view)
  drawStatusBar(ctx, state)
  view.particles.tick(ctx, view.dtMs)

  // 显式状态渲染分派：每个对局阶段独立分支。
  const phase = resolveRenderPhase(state, view)
  if (phase === 'autumn') {
    // 秋天进行中：无遮罩，横幅由草地层绘制。
  } else if (phase === 'winter') {
    // 冬天进行中：无遮罩，雪幕由草地层绘制。
  } else if (phase === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续 · R 重开本局')
  } else if (phase === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '全部过关', '五关冬天全部熬过 · 总分 ' + state.score + ' · 按 R 或点击再来一轮', THEME.gold)
  } else if (phase === 'over') {
    const reason = state.failReason === 'starve'
      ? '冬天饿晕了 · 按 R 或点击重试'
      : (state.failReason === 'timeout' ? '总时钟耗尽 · 按 R 或点击重试' : '一颗坚果都没埋下，没能过冬 · 按 R 或点击重试')
    drawOverlay(ctx, VIEW_W, VIEW_H, '没能过冬', reason, THEME.bad)
  }

  // 最末尾层：帮助面板（help 分支）与 60x24 说明按钮，永远位于最上层。
  if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
