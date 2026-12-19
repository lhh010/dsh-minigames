/**
 * 滚铁环纯 Canvas 渲染层：俯视赛道。铁环固定在屏幕左侧约 1/4 处，
 * 赛道随前进向左滚动；车道为水平亮带，两侧路缘加桩门（两根木桩夹开口）、
 * 水坑、终点格纹带与复活点小旗。顶部 HUD（关 / 环 / 门 / 风 + 右锚时间
 * 与得分）与赛道进度条；铁环下方是倾角平衡表；下方草地画侧风箭头。
 * 底部状态栏左侧动态提示（限宽）、右侧右锚快捷键。渲染末尾按显式阶段
 * 分支（playing / paused / win / over）绘制遮罩，最后在最顶层绘制帮助
 * 面板（15-16px，8 行）与右上角 60x24「说明」按钮。本模块纯绘制，
 * 不修改游戏逻辑状态，不含反引号模板字符串。
 */
import { THEME, accent, drawBackground, drawOverlay, glow, hudPair, noGlow, roundRectPath } from '../theme.ts'
import {
  HOOP_R,
  LANE_HALF,
  LEVEL_COUNT,
  PEG_R,
  VIEW_H,
  VIEW_W,
  levelConfig,
  type HoopRollingState,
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

/** 顶部 HUD 面板矩形（12..556 x 10..44）。 */
export const HUD_RECT: Rect = { x: 12, y: 10, w: 544, h: 34 }
/** 赛道进度条矩形（12..708 x 48..56）。 */
export const PROGRESS_RECT: Rect = { x: 12, y: 48, w: 696, h: 8 }
/** 右上角 60x24 说明按钮矩形（648..708 x 10..34，与 HUD 间距 92px）。 */
export const HELP_RECT: Rect = { x: 648, y: 10, w: 60, h: 24 }
/** 底部状态栏矩形（12..628 x 366..392）。 */
export const STATUS_RECT: Rect = { x: 12, y: 366, w: 616, h: 26 }
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，60..660 x 56..356）。 */
export const HELP_PANEL: Rect = { x: 60, y: 56, w: 600, h: 300 }

/** 车道中心线的屏幕 y（车道占 104..296）。 */
const LANE_CY = 200
/** 铁环固定屏幕 x（前方留 ~550px 预判视野）。 */
const HOOP_SX = 170
/** 镜头最左能到的世界 x（起点附近不放大多余空白）。 */
const CAM_MIN = -40

/** 帮助面板完整文案（共 8 行：1 行 16px 标题 + 7 行 15px 规则）。 */
const HELP_LINES: readonly string[] = [
  '滚铁环 · 规则与技巧',
  '1. 目标：W / ↑ 推环加速，A / D 左右搬环，穿过每对木桩门抵达终点，共 5 关。',
  '2. 平衡：搬环会累积倾角，速度越快累积越快；松开方向键倾角会慢慢回正。',
  '3. 倒环：倾角打满即倒环，扣 1 个备用环并退回最近穿过的门；3 环用尽失败。',
  '4. 桩门：从两桩中间穿过 +10 分并加 1.2 秒；蹭到木桩倾角骤增、掉速。',
  '5. 水坑让环明显减速；压路缘会把环打歪；第 2 关起有换向侧风（换风有提示）。',
  '6. 技巧：别让环失速——速度太低环会自己打晃；宁可松手回正也别连续猛打。',
  '7. 按键：W / ↑ 推环 · A / D 搬环 · P 暂停 · R 重开 · H 说明。',
]

/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

/** 点是否落在矩形内部。 */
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
export function resolveRenderPhase(state: HoopRollingState): RenderPhase {
  if (state.paused && state.phase === 'playing') return 'paused'
  if (state.phase === 'win') return 'win'
  if (state.phase === 'over') return 'over'
  return 'playing'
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

/** 顶部 HUD：左侧 关/环/门/风 四项 + 右锚时间与得分（同带净距均 >= 20px）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: HoopRollingState): void {
  drawCard(ctx, HUD_RECT, 9)
  const y = 32
  const passed = state.gates.filter((g) => g.passed).length
  hudPair(ctx, 20, y, '关', (state.level + 1) + '/' + LEVEL_COUNT, 'left', THEME.text)
  hudPair(ctx, 90, y, '环', String(state.hoops), 'left', state.hoops <= 1 ? THEME.bad : THEME.good)
  hudPair(ctx, 150, y, '门', passed + '/' + state.gates.length, 'left', accent(0))
  hudPair(ctx, 250, y, '风', windLabel(state.wind), 'left', accent(5))
  hudPair(ctx, 460, y, '时间', formatTime(state.time), 'right', state.time <= 5 ? THEME.bad : THEME.text)
  hudPair(ctx, 552, y, '得分', String(state.score), 'right', THEME.gold)
}

/** 风力标签：无风显示「无」，否则按强度显示 1-3 个方向箭头。 */
function windLabel(wind: number): string {
  if (wind === 0) return '无'
  const bars = Math.min(3, Math.ceil(Math.abs(wind) / 40))
  const arrow = wind > 0 ? '↓' : '↑'
  let label = ''
  for (let i = 0; i < bars; i += 1) label += arrow
  return label
}

/** 赛道进度条：起点到终点的细轨道 + 金色进度点（无文字）。 */
function drawProgress(ctx: CanvasRenderingContext2D, state: HoopRollingState): void {
  const cfg = levelConfig(state.level)
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, PROGRESS_RECT.x, PROGRESS_RECT.y, PROGRESS_RECT.w, PROGRESS_RECT.h, 4)
  ctx.fill()
  const p = Math.max(0, Math.min(1, state.x / cfg.length))
  const cx = PROGRESS_RECT.x + PROGRESS_RECT.w * p
  ctx.fillStyle = THEME.gold
  ctx.beginPath()
  ctx.arc(cx, PROGRESS_RECT.y + PROGRESS_RECT.h / 2, 4, 0, Math.PI * 2)
  ctx.fill()
  // 终点端一小段旗色提醒。
  ctx.fillStyle = THEME.panelEdge
  ctx.fillRect(PROGRESS_RECT.x + PROGRESS_RECT.w - 6, PROGRESS_RECT.y + 2, 4, PROGRESS_RECT.h - 4)
}

/** 车道底带：亮带 + 两侧路缘 + 世界距离刻度。 */
function drawLane(ctx: CanvasRenderingContext2D, camX: number, length: number): void {
  ctx.fillStyle = '#20202f'
  ctx.fillRect(0, LANE_CY - LANE_HALF, VIEW_W, LANE_HALF * 2)
  ctx.strokeStyle = '#3d3d58'
  ctx.lineWidth = 2
  for (const edge of [LANE_CY - LANE_HALF, LANE_CY + LANE_HALF]) {
    ctx.beginPath()
    ctx.moveTo(0, edge + 1)
    ctx.lineTo(VIEW_W, edge + 1)
    ctx.stroke()
  }
  ctx.lineWidth = 1
  // 世界坐标每 250px 一道浅刻度，制造滚动感。
  ctx.strokeStyle = 'rgba(226,226,238,0.07)'
  for (let wx = 0; wx <= length + 400; wx += 250) {
    const x = wx - camX
    if (x < -4 || x > VIEW_W + 4) continue
    ctx.beginPath()
    ctx.moveTo(x, LANE_CY - LANE_HALF + 6)
    ctx.lineTo(x, LANE_CY + LANE_HALF - 6)
    ctx.stroke()
  }
}

/** 水坑：半透明蓝椭圆。 */
function drawPuddles(ctx: CanvasRenderingContext2D, state: HoopRollingState, camX: number): void {
  for (const p of state.puddles) {
    const x = p.x - camX
    if (x < -80 || x > VIEW_W + 80) continue
    ctx.fillStyle = 'rgba(125,207,255,0.14)'
    ctx.strokeStyle = 'rgba(125,207,255,0.32)'
    ctx.beginPath()
    ctx.ellipse(x, LANE_CY + p.y, p.w / 2, p.h / 2, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
}

/** 桩门：两根木桩夹一条开口，已过的门减淡。 */
function drawGates(ctx: CanvasRenderingContext2D, state: HoopRollingState, camX: number): void {
  for (const g of state.gates) {
    const x = g.x - camX
    if (x < -24 || x > VIEW_W + 24) continue
    ctx.globalAlpha = g.passed ? 0.3 : 1
    for (const side of [g.gapY - g.half, g.gapY + g.half]) {
      const y = LANE_CY + side
      ctx.fillStyle = '#45455f'
      ctx.beginPath()
      ctx.arc(x, y, PEG_R + 2, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = accent(3)
      ctx.beginPath()
      ctx.arc(x, y, PEG_R, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }
}

//** 终点：车道全高的格纹带。 */
function drawFinish(ctx: CanvasRenderingContext2D, camX: number, length: number): void {
  const x = length - camX
  if (x < -30 || x > VIEW_W + 30) return
  const top = LANE_CY - LANE_HALF
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#e2e2ee' : '#34344a'
      ctx.fillRect(x + col * 10, top + (row * LANE_HALF * 2) / 8, 10, (LANE_HALF * 2) / 8)
    }
  }
}

/** 复活点小旗（起点外最近穿过的门开口中心）。 */
function drawRespawn(ctx: CanvasRenderingContext2D, state: HoopRollingState, camX: number): void {
  if (state.respawnX <= 0) return
  const x = state.respawnX - camX
  if (x < -12 || x > VIEW_W + 12) return
  const y = LANE_CY + state.respawnY
  ctx.fillStyle = 'rgba(115,218,202,0.85)'
  ctx.beginPath()
  ctx.moveTo(x, y - 7)
  ctx.lineTo(x + 8, y)
  ctx.lineTo(x, y + 7)
  ctx.closePath()
  ctx.fill()
}

/** 铁环：投影随倾角偏移 + 发光环体 + 环下平衡表（无文字）。 */
function drawHoop(ctx: CanvasRenderingContext2D, state: HoopRollingState): void {
  const y = LANE_CY + state.y
  // 投影往倾角反侧偏，暗示环身倾斜。
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  ctx.beginPath()
  ctx.ellipse(HOOP_SX - state.tilt * 7, y + 4, HOOP_R + 2, HOOP_R * 0.5, 0, 0, Math.PI * 2)
  ctx.fill()
  // 环体：倾角越深越偏红。
  const absTilt = Math.abs(state.tilt)
  const body = absTilt >= 0.55 ? THEME.bad : absTilt >= 0.3 ? THEME.gold : accent(0)
  glow(ctx, body, 8)
  ctx.strokeStyle = body
  ctx.lineWidth = 3.5
  ctx.beginPath()
  ctx.arc(HOOP_SX, y, HOOP_R, 0, Math.PI * 2)
  ctx.stroke()
  noGlow(ctx)
  ctx.lineWidth = 1
  // 高速时的两道速度线。
  if (state.vx > 280) {
    ctx.strokeStyle = 'rgba(226,226,238,0.25)'
    ctx.beginPath()
    ctx.moveTo(HOOP_SX - HOOP_R - 8, y - 4)
    ctx.lineTo(HOOP_SX - HOOP_R - 20, y - 4)
    ctx.moveTo(HOOP_SX - HOOP_R - 8, y + 4)
    ctx.lineTo(HOOP_SX - HOOP_R - 16, y + 4)
    ctx.stroke()
  }
  // 平衡表：80px 宽的横条，指针位置即倾角。
  const gx = HOOP_SX - 40
  const gy = y + HOOP_R + 14
  ctx.fillStyle = 'rgba(13,13,20,0.55)'
  roundRectPath(ctx, gx, gy - 4, 80, 8, 4)
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
  ctx.strokeStyle = 'rgba(226,226,238,0.35)'
  ctx.beginPath()
  ctx.moveTo(gx + 40, gy - 4)
  ctx.lineTo(gx + 40, gy + 4)
  ctx.stroke()
  ctx.fillStyle = body
  ctx.beginPath()
  ctx.arc(gx + 40 + state.tilt * 34, gy, 4, 0, Math.PI * 2)
  ctx.fill()
}

/** 侧风箭头（车道下方草地，无文字，强度 1-3 支）。 */
function drawWindArrows(ctx: CanvasRenderingContext2D, state: HoopRollingState): void {
  if (state.wind === 0) return
  const bars = Math.min(3, Math.ceil(Math.abs(state.wind) / 40))
  const down = state.wind > 0
  ctx.strokeStyle = accent(5)
  ctx.globalAlpha = 0.55
  ctx.lineWidth = 2
  for (let i = 0; i < bars; i += 1) {
    const x = 608 + i * 22
    const top = down ? 306 : 322
    const bottom = down ? 322 : 338
    ctx.beginPath()
    ctx.moveTo(x, top)
    ctx.lineTo(x, bottom)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x - 4, down ? bottom - 5 : top + 5)
    ctx.lineTo(x, down ? bottom : top)
    ctx.lineTo(x + 4, down ? bottom - 5 : top + 5)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  ctx.lineWidth = 1
}

/** 关卡横幅（赛道上方居中）与提示横幅（其下，警示类红色）。 */
function drawBanners(ctx: CanvasRenderingContext2D, state: HoopRollingState): void {
  ctx.textAlign = 'center'
  if (state.bannerTimer > 0) {
    ctx.font = 'bold 22px system-ui, sans-serif'
    ctx.fillStyle = THEME.gold
    ctx.globalAlpha = Math.min(1, state.bannerTimer)
    ctx.fillText(state.banner, VIEW_W / 2, 80)
    ctx.globalAlpha = 1
  }
  if (state.noticeTimer > 0) {
    const bad = isBadNotice(state.notice)
    ctx.font = 'bold 15px system-ui, sans-serif'
    ctx.fillStyle = bad ? THEME.bad : THEME.text
    ctx.globalAlpha = Math.min(1, state.noticeTimer)
    ctx.fillText(state.notice, VIEW_W / 2, 102)
    ctx.globalAlpha = 1
  }
}

/** 提示是否属于危险类（用于横幅配色）。 */
function isBadNotice(notice: string): boolean {
  return notice.indexOf('倒环') >= 0 || notice.indexOf('蹭') >= 0
    || notice.indexOf('路缘') >= 0 || notice.indexOf('用尽') >= 0 || notice.indexOf('耗尽') >= 0
}

/** 底部状态栏：左动态提示（限宽防碰）+ 右锚快捷键（净距 >= 20px）。 */
function drawStatusBar(ctx: CanvasRenderingContext2D, state: HoopRollingState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 18
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const fresh = state.noticeTimer > 0
  ctx.fillStyle = fresh && isBadNotice(state.notice) ? THEME.bad : THEME.text
  const text = fresh ? state.notice : '推环提速，A / D 搬环，从两桩中间穿过去'
  ctx.fillText(text, STATUS_RECT.x + 12, y, 360)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('P 暂停 · R 重开 · H 说明', STATUS_RECT.x + STATUS_RECT.w - 12, y)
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
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 26, HELP_PANEL.y + 64 + (i - 1) * 32, HELP_PANEL.w - 52)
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
  * 渲染滚铁环完整一帧。
  * 绘制顺序：背景 → 车道 → 水坑 → 桩门 → 终点 → 复活点 → 铁环与平衡表
  * → 侧风箭头 → HUD 与进度条 → 横幅 → 状态栏 → 按显式阶段分支
  * （playing / paused / win / over）绘制遮罩 → 最末尾绘制帮助面板
  * （help 分支）与 60x24「说明」按钮。
  * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
  * @param state - 当前纯逻辑状态（含 paused / helpOpen 渲染标记）。
  */
export function renderHoopRolling(ctx: CanvasRenderingContext2D, state: HoopRollingState): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  const cfg = levelConfig(state.level)
  const camX = Math.max(CAM_MIN, state.x - HOOP_SX)
  drawLane(ctx, camX, cfg.length)
  drawPuddles(ctx, state, camX)
  drawGates(ctx, state, camX)
  drawFinish(ctx, camX, cfg.length)
  drawRespawn(ctx, state, camX)
  drawHoop(ctx, state)
  drawWindArrows(ctx, state)
  drawHud(ctx, state)
  drawProgress(ctx, state)
  drawBanners(ctx, state)
  drawStatusBar(ctx, state)

  // 显式状态渲染分派：每个对局阶段独立分支。
  const phase = resolveRenderPhase(state)
  if (phase === 'playing') {
    // 滚动进行中：无遮罩，完整显示赛道与铁环。
  } else if (phase === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续 · R 重开')
  } else if (phase === 'win') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '滚到终点',
      '五关全部冲线 · 总分 ' + state.score + ' · 点击或按 R 再来一轮',
      THEME.gold,
    )
  } else if (phase === 'over') {
    const reason = state.time <= 0 ? '时间耗尽' : '备用环用尽'
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '滚环失败',
      '第 ' + (state.level + 1) + ' 关 · ' + reason + ' · 总分 ' + state.score + ' · 点击或按 R 重来',
      THEME.bad,
    )
  }

  // 最末尾层：帮助面板（help 分支）与 60x24 说明按钮，永远位于最上层。
  if (state.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, state.helpOpen)
}
