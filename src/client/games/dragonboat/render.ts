/**
 * 龙舟竞渡（Dragonboat）纯 Canvas 渲染器：绘制顶部 HUD、赛程领航条与浮标播报、
 * 横向双道竞速河面（AI 赛道、主航道、浅滩减速带、蛇形浮标闸门、龙舟与双侧划手）、
 * 底部左右桨节奏仪与合拍同步表，以及末尾最顶层的「说明」按钮与玩法帮助面板。
 */
import {
  THEME, accent, createParticles, drawBackground, drawOverlay, glow, hudPair, noGlow, roundRectPath,
} from '../theme.ts'
import {
  BANK_CYCLE_MAX, BANK_READY_TIME, BOUNDARY_Y, HELP_BTN, LANE_HALF_W, MAX_LEVEL, MAX_YAW,
  SYNC_X2_THRESHOLD, SYNC_X3_THRESHOLD, VIEW_H, VIEW_W, YAW_SYNC_LIMIT,
  drainEvents, nextPendingBuoy,
  type Buoy, type DragonboatState,
} from './engine.ts'

/** 界面分区逻辑矩形（全局互不重叠，供渲染与布局核验共用）。 */
export const UI_RECTS = {
  hudBar: { x: 8, y: 8, w: 628, h: 32 },
  helpBtn: HELP_BTN,
  progressCard: { x: 8, y: 48, w: 392, h: 28 },
  buoyCard: { x: 412, y: 48, w: 300, h: 28 },
  river: { x: 8, y: 84, w: 704, h: 256 },
  leftBank: { x: 8, y: 348, w: 224, h: 84 },
  syncCard: { x: 244, y: 348, w: 232, h: 84 },
  rightBank: { x: 488, y: 348, w: 224, h: 84 },
  helpPanel: { x: 110, y: 56, w: 500, h: 332 },
} as const

/** 渲染显式状态分支类型。 */
export type RenderMode = 'playing' | 'over' | 'win' | 'help' | 'paused'

/** 河道纵坐标关键位置（位于 river 矩形 y: 84..340 内部）。 */
const SHORE_TOP_Y = 102
const AI_LANE_CENTER_Y = 123
const LANE_DIVIDER_Y = 144
const PLAYER_CENTER_Y = 233
const SHORE_BOT_Y = 322
/** 玩家船头在河道视口中的固定水平锚点（px）。 */
const PLAYER_SCREEN_X = 190
/** 河道水平比例：每米赛程对应画布像素。 */
const PX_PER_METER = 2.0
/** 玩家赛段横向比例：每世界单位对应画布像素（±82 -> ±82px，落在 151..315）。 */
const PY_PER_UNIT = 1.0

/** 帮助面板正文（7 行，15px 字体，简洁完整说明核心机制）。 */
const HELP_LINES: readonly string[] = [
  'F 划左桨（推船向右/下偏），J 划右桨（推船向左/上偏）',
  '桨条进入绿色就绪区再划可打满力，过早抢划会疲软失拍',
  '在合拍窗口内交替划 F / J 积攒同步值，触发 x2 / x3 加速',
  '偏离中央主航道会遇浅滩减速，撞击河岸护栏将受罚降速',
  '浮标提前播报绕行侧：连划同侧两桨转向绕过再切回交替',
  '共 5 场竞速，对手更快、浮标更密、合拍窗口逐场收窄',
  'P 暂停 · R 重开 · 率先冲线晋级，落后则挑战失败',
]

/** 渲染层持有的水花与过标粒子池。 */
const particles = createParticles()

/**
 * 将世界纵向赛程坐标转换为河道视口内的屏幕 X 坐标。
 * @param worldX - 世界赛程位置（米）。
 * @param camX - 相机左缘对应的玩家世界位置（米）。
 * @returns 屏幕 X 坐标（px）。
 */
function worldToScreenX(worldX: number, camX: number): number {
  return PLAYER_SCREEN_X + (worldX - camX) * PX_PER_METER
}

/**
 * 将玩家航道横向偏移量转换为屏幕 Y 坐标。
 * @param laneY - 航道横向坐标（0 为中心，负上正下）。
 * @returns 屏幕 Y 坐标（px）。
 */
function laneToScreenY(laneY: number): number {
  return PLAYER_CENTER_Y + laneY * PY_PER_UNIT
}

/**
 * 由同步倍率档位返回对应的强调色。
 * @param mult - 同步倍率（1 / 2 / 3）。
 * @returns 颜色字符串。
 */
function syncColorOf(mult: 1 | 2 | 3): string {
  if (mult === 3) return THEME.gold
  if (mult === 2) return accent(5)
  return THEME.text
}

/**
 * 判定当前帧应进入的显式渲染分支。
 * @param state - 游戏逻辑状态。
 * @param paused - 是否处于暂停状态。
 * @param helpOpen - 帮助面板是否展开。
 * @returns 渲染模式标签。
 */
export function resolveRenderMode(state: DragonboatState, paused: boolean, helpOpen: boolean): RenderMode {
  if (helpOpen) return 'help'
  if (paused) return 'paused'
  if (state.phase === 'win') return 'win'
  if (state.phase === 'over') return 'over'
  return 'playing'
}

/**
 * 绘制顶部状态栏（关卡、得分、合拍同步、赛程），所有动态数字右锚定或定宽。
 * @param ctx - 画布上下文。
 * @param state - 游戏状态。
 */
function drawTopHud(ctx: CanvasRenderingContext2D, state: DragonboatState): void {
  const r = UI_RECTS.hudBar
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 8)
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()

  const y = 28
  ctx.font = '700 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.gold
  ctx.fillText('第 ' + state.level + '/' + MAX_LEVEL + ' 场', 18, y)

  hudPair(ctx, 248, y, '得分', String(state.score), 'right', THEME.text)

  const sColor = syncColorOf(state.syncMultiplier)
  hudPair(ctx, 398, y, '合拍', 'x' + state.syncMultiplier + ' ' + Math.round(state.sync) + '%', 'right', sColor)

  const dist = Math.min(state.raceLength, Math.floor(state.x))
  hudPair(ctx, 624, y, '赛程', dist + '/' + state.raceLength + 'm', 'right', THEME.text)
}

/**
 * 绘制第二行：左侧赛程领航迷你条 + 右侧前方浮标绕行播报卡。
 * @param ctx - 画布上下文。
 * @param state - 游戏状态。
 */
function drawSubHeader(ctx: CanvasRenderingContext2D, state: DragonboatState): void {
  // 左侧领航条卡片
  const pr = UI_RECTS.progressCard
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, pr.x, pr.y, pr.w, pr.h, 6)
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()

  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('领航', pr.x + 10, pr.y + 18)

  const trackX = pr.x + 56
  const trackY = pr.y + 11
  const trackW = pr.w - 72
  const trackH = 6
  ctx.fillStyle = '#121521'
  roundRectPath(ctx, trackX, trackY, trackW, trackH, 3)
  ctx.fill()

  // 迷你条上的浮标刻度
  for (let i = 0; i < state.buoys.length; i += 1) {
    const b = state.buoys[i]!
    const bx = trackX + Math.min(1, b.x / state.raceLength) * trackW
    ctx.fillStyle = b.status === 'passed' ? THEME.good : b.status === 'missed' ? THEME.bad : THEME.gold
    ctx.fillRect(bx - 1, trackY - 2, 2, trackH + 4)
  }

  // AI 位置点（红色）与玩家位置点（青金色）
  const aiPos = trackX + Math.min(1, Math.max(0, state.aiX / state.raceLength)) * trackW
  const plPos = trackX + Math.min(1, Math.max(0, state.x / state.raceLength)) * trackW
  ctx.fillStyle = THEME.bad
  ctx.beginPath()
  ctx.arc(aiPos, trackY + 1, 4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = accent(5)
  glow(ctx, accent(5), 6)
  ctx.beginPath()
  ctx.arc(plPos, trackY + 5, 4.5, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)

  // 右侧前方浮标播报卡片
  const br = UI_RECTS.buoyCard
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, br.x, br.y, br.w, br.h, 6)
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()

  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('前方浮标', br.x + 10, br.y + 18)

  const nextB = nextPendingBuoy(state)
  ctx.font = '700 12px system-ui, sans-serif'
  ctx.textAlign = 'right'
  if (nextB !== null) {
    const distM = Math.max(0, Math.round(nextB.x - state.x))
    const label = nextB.passSide === 'top' ? '↑ 走上方(连J) ' + distM + 'm' : '↓ 走下方(连F) ' + distM + 'm'
    ctx.fillStyle = nextB.passSide === 'top' ? accent(5) : THEME.gold
    ctx.fillText(label, br.x + br.w - 10, br.y + 18)
  } else {
    const leftM = Math.max(0, Math.round(state.raceLength - state.x))
    ctx.fillStyle = THEME.good
    ctx.fillText('冲刺终点 ' + leftM + 'm', br.x + br.w - 10, br.y + 18)
  }
}

/**
 * 绘制一艘龙舟（船身、龙头、龙尾及双侧动态划手与船桨）。
 * @param ctx - 画布上下文。
 * @param cx - 船体中心屏幕 X。
 * @param cy - 船体中心屏幕 Y。
 * @param yaw - 船体偏航角（弧度）。
 * @param hullColor - 船身主色。
 * @param trimColor - 龙头与纹饰强调色。
 * @param leftSwing - 左桨（船上方）摆动幅度 0..1。
 * @param rightSwing - 右桨（船下方）摆动幅度 0..1。
 * @param auraColor - 同步光环颜色，无光环传 null。
 */
function drawDragonBoat(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  yaw: number,
  hullColor: string,
  trimColor: string,
  leftSwing: number,
  rightSwing: number,
  auraColor: string | null,
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(yaw)

  // 水面尾迹 V 形波纹
  ctx.strokeStyle = 'rgba(180,230,255,0.22)'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.moveTo(-36, -3)
  ctx.lineTo(-68, -14)
  ctx.moveTo(-36, 3)
  ctx.lineTo(-68, 14)
  ctx.stroke()

  // 双侧 4 对划桨（左桨在上方 -y，右桨在下方 +y）
  const seatXs = [-20, -7, 6, 19]
  ctx.lineWidth = 2.2
  for (let i = 0; i < seatXs.length; i += 1) {
    const sx = seatXs[i]!
    // 左桨（-y）
    const lAng = -0.35 + leftSwing * 1.15
    const lx = sx - Math.sin(lAng) * 18
    const ly = -8 - Math.cos(lAng) * 14
    ctx.strokeStyle = leftSwing > 0.1 ? trimColor : 'rgba(226,226,238,0.65)'
    ctx.beginPath()
    ctx.moveTo(sx, -7)
    ctx.lineTo(lx, ly)
    ctx.stroke()
    // 右桨（+y）
    const rAng = -0.35 + rightSwing * 1.15
    const rx = sx - Math.sin(rAng) * 18
    const ry = 8 + Math.cos(rAng) * 14
    ctx.strokeStyle = rightSwing > 0.1 ? trimColor : 'rgba(226,226,238,0.65)'
    ctx.beginPath()
    ctx.moveTo(sx, 7)
    ctx.lineTo(rx, ry)
    ctx.stroke()
  }

  // 同步倍率光晕
  if (auraColor !== null) {
    glow(ctx, auraColor, 14)
  }

  // 龙舟船体
  ctx.fillStyle = hullColor
  ctx.beginPath()
  ctx.moveTo(38, 0)
  ctx.quadraticCurveTo(22, -10, -28, -8)
  ctx.lineTo(-38, 0)
  ctx.lineTo(-28, 8)
  ctx.quadraticCurveTo(22, 10, 38, 0)
  ctx.closePath()
  ctx.fill()
  noGlow(ctx)

  ctx.strokeStyle = trimColor
  ctx.lineWidth = 1.5
  ctx.stroke()

  // 船内鼓手与划手头盔点缀
  for (let i = 0; i < seatXs.length; i += 1) {
    const sx = seatXs[i]!
    ctx.fillStyle = '#f5f6ff'
    ctx.beginPath()
    ctx.arc(sx, -3.5, 2.2, 0, Math.PI * 2)
    ctx.arc(sx, 3.5, 2.2, 0, Math.PI * 2)
    ctx.fill()
  }
  // 船头龙首与船尾龙尾
  ctx.fillStyle = trimColor
  ctx.beginPath()
  ctx.moveTo(34, -4)
  ctx.lineTo(46, -2)
  ctx.lineTo(44, 3)
  ctx.lineTo(34, 4)
  ctx.closePath()
  ctx.fill()
  // 龙眼
  ctx.fillStyle = '#14141d'
  ctx.beginPath()
  ctx.arc(40, -1, 1.3, 0, Math.PI * 2)
  ctx.fill()
  // 龙尾旗
  ctx.strokeStyle = trimColor
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(-36, 0)
  ctx.lineTo(-44, -6)
  ctx.stroke()

  ctx.restore()
}

/**
 * 绘制单个浮标闸门及其合法绕行区（绿色）与禁行侧提示（红色虚线）。
 * @param ctx - 画布上下文。
 * @param b - 浮标对象。
 * @param sx - 浮标屏幕 X 坐标。
 */
function drawBuoy(ctx: CanvasRenderingContext2D, b: Buoy, sx: number): void {
  const sy = laneToScreenY(b.y)
  const topWall = laneToScreenY(-BOUNDARY_Y)
  const botWall = laneToScreenY(BOUNDARY_Y)

  // 合法绕行通道绿色亮带，禁行侧红色虚线
  ctx.save()
  if (b.status === 'pending') {
    const passTop = b.passSide === 'top'
    ctx.strokeStyle = 'rgba(158,206,106,0.52)'
    ctx.lineWidth = 4
    ctx.beginPath()
    if (passTop) {
      ctx.moveTo(sx, topWall + 4)
      ctx.lineTo(sx, sy - 14)
    } else {
      ctx.moveTo(sx, sy + 14)
      ctx.lineTo(sx, botWall - 4)
    }
    ctx.stroke()

    ctx.strokeStyle = 'rgba(247,118,142,0.45)'
    ctx.lineWidth = 2
    ctx.setLineDash([5, 5])
    ctx.beginPath()
    if (passTop) {
      ctx.moveTo(sx, sy + 14)
      ctx.lineTo(sx, botWall - 4)
    } else {
      ctx.moveTo(sx, topWall + 4)
      ctx.lineTo(sx, sy - 14)
    }
    ctx.stroke()
    ctx.setLineDash([])
  }

  const fill = b.status === 'passed' ? THEME.good : b.status === 'missed' ? THEME.bad : (b.passSide === 'top' ? accent(5) : THEME.gold)
  if (b.status === 'pending') glow(ctx, fill, 10)
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.arc(sx, sy, 11, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)

  ctx.strokeStyle = '#12141f'
  ctx.lineWidth = 2
  ctx.stroke()

  ctx.font = 'bold 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#11121a'
  const icon = b.status === 'passed' ? '✓' : b.status === 'missed' ? '✕' : (b.passSide === 'top' ? '↑' : '↓')
  ctx.fillText(icon, sx, sy + 4)
  ctx.restore()
}

/**
 * 绘制横向双赛道河面、浅滩减速带、河岸边界、终点线、浮标与双方龙舟。
 * @param ctx - 画布上下文。
 * @param state - 游戏状态。
 * @param paused - 是否暂停（暂停时不推进粒子寿命）。
 */
function drawRiver(ctx: CanvasRenderingContext2D, state: DragonboatState, paused: boolean): void {
  const r = UI_RECTS.river
  const camX = state.x

  ctx.save()
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 10)
  ctx.clip()

  // 深蓝河水底色
  ctx.fillStyle = '#0f2034'
  ctx.fillRect(r.x, r.y, r.w, r.h)

  // 上下河岸堤坝
  ctx.fillStyle = '#1a2722'
  ctx.fillRect(r.x, r.y, r.w, SHORE_TOP_Y - r.y)
  ctx.fillRect(r.x, SHORE_BOT_Y, r.w, r.y + r.h - SHORE_BOT_Y)

  // AI 专属上方赛道
  ctx.fillStyle = '#13263c'
  ctx.fillRect(r.x, SHORE_TOP_Y, r.w, LANE_DIVIDER_Y - SHORE_TOP_Y)

  // 玩家浅滩减速边缘区（|laneY| > LANE_HALF_W）
  const mainTop = laneToScreenY(-LANE_HALF_W)
  const mainBot = laneToScreenY(LANE_HALF_W)
  const wallTop = laneToScreenY(-BOUNDARY_Y)
  const wallBot = laneToScreenY(BOUNDARY_Y)
  ctx.fillStyle = 'rgba(247,118,142,0.10)'
  ctx.fillRect(r.x, LANE_DIVIDER_Y, r.w, mainTop - LANE_DIVIDER_Y)
  ctx.fillRect(r.x, mainBot, r.w, SHORE_BOT_Y - mainBot)

  // 玩家中央高速主航道
  ctx.fillStyle = 'rgba(122,162,247,0.11)'
  ctx.fillRect(r.x, mainTop, r.w, mainBot - mainTop)

  // 水面滚动波纹与距离标尺
  ctx.strokeStyle = 'rgba(125,207,255,0.13)'
  ctx.lineWidth = 1.2
  const waveOffset = ((camX * PX_PER_METER) % 64 + 64) % 64
  for (let wx = r.x - waveOffset; wx < r.x + r.w + 64; wx += 64) {
    for (let wy = 118; wy < SHORE_BOT_Y; wy += 36) {
      const sway = Math.sin(state.elapsed * 3 + wx * 0.03 + wy) * 2
      ctx.beginPath()
      ctx.moveTo(wx, wy + sway)
      ctx.quadraticCurveTo(wx + 14, wy - 3 + sway, wx + 28, wy + sway)
      ctx.stroke()
    }
  }

  // 赛道分界浮绳（AI 道与玩家道之间）
  ctx.strokeStyle = 'rgba(226,226,238,0.32)'
  ctx.lineWidth = 1.5
  ctx.setLineDash([8, 8])
  ctx.beginPath()
  ctx.moveTo(r.x, LANE_DIVIDER_Y)
  ctx.lineTo(r.x + r.w, LANE_DIVIDER_Y)
  ctx.stroke()

  // 主航道边界虚线
  ctx.strokeStyle = 'rgba(158,206,106,0.34)'
  ctx.lineWidth = 1
  ctx.setLineDash([6, 6])
  ctx.beginPath()
  ctx.moveTo(r.x, mainTop)
  ctx.lineTo(r.x + r.w, mainTop)
  ctx.moveTo(r.x, mainBot)
  ctx.lineTo(r.x + r.w, mainBot)
  ctx.stroke()
  ctx.setLineDash([])

  // 河岸碰撞护栏红白浮球线
  ctx.strokeStyle = 'rgba(247,118,142,0.55)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(r.x, wallTop)
  ctx.lineTo(r.x + r.w, wallTop)
  ctx.moveTo(r.x, wallBot)
  ctx.lineTo(r.x + r.w, wallBot)
  ctx.stroke()

  // 终点冲刺浮门
  const finishSx = worldToScreenX(state.raceLength, camX)
  if (finishSx >= r.x - 20 && finishSx <= r.x + r.w + 20) {
    const sq = 10
    for (let fy = SHORE_TOP_Y; fy < SHORE_BOT_Y; fy += sq) {
      const odd = Math.floor((fy - SHORE_TOP_Y) / sq) % 2 === 0
      ctx.fillStyle = odd ? '#e2e2ee' : '#1b1d2b'
      ctx.fillRect(finishSx - 4, fy, 8, Math.min(sq, SHORE_BOT_Y - fy))
    }
    ctx.font = 'bold 12px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.gold
    ctx.fillText('终点', finishSx, SHORE_TOP_Y - 4)
  }

  // 绘制可见浮标闸门
  for (let i = 0; i < state.buoys.length; i += 1) {
    const b = state.buoys[i]!
    const sx = worldToScreenX(b.x, camX)
    if (sx < r.x - 24 || sx > r.x + r.w + 24) continue
    drawBuoy(ctx, b, sx)
  }

  // 绘制 AI 龙舟（在上方赛道）及超屏方向指示
  const aiSx = worldToScreenX(state.aiX, camX)
  const aiSwing = Math.max(0, Math.sin(state.aiStrokePhase))
  if (aiSx >= r.x - 50 && aiSx <= r.x + r.w + 50) {
    drawDragonBoat(ctx, aiSx, AI_LANE_CENTER_Y, 0, '#7c2b3c', THEME.bad, aiSwing, aiSwing, null)
    ctx.font = '600 11px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.bad
    ctx.fillText('敌舟', Math.max(r.x + 28, Math.min(r.x + r.w - 28, aiSx)), SHORE_TOP_Y + 12)
  } else if (aiSx > r.x + r.w + 50) {
    ctx.font = '700 11px system-ui, sans-serif'
    ctx.textAlign = 'right'
    ctx.fillStyle = THEME.bad
    ctx.fillText('敌舟领先 +' + Math.round(state.aiX - state.x) + 'm →', r.x + r.w - 10, SHORE_TOP_Y + 14)
  } else {
    ctx.font = '700 11px system-ui, sans-serif'
    ctx.textAlign = 'left'
    ctx.fillStyle = THEME.good
    ctx.fillText('← 已甩开敌舟 ' + Math.round(state.x - state.aiX) + 'm', r.x + 10, SHORE_TOP_Y + 14)
  }

  // 绘制玩家龙舟
  const plSy = laneToScreenY(state.laneY)
  const lSwing = state.leftBank.anim > 0 ? state.leftBank.anim / 0.24 : 0
  const rSwing = state.rightBank.anim > 0 ? state.rightBank.anim / 0.24 : 0
  const aura = state.syncMultiplier === 3 ? THEME.gold : state.syncMultiplier === 2 ? accent(5) : null
  drawDragonBoat(ctx, PLAYER_SCREEN_X, plSy, state.yaw, '#1f5a6e', THEME.gold, lSwing, rSwing, aura)

  // 消费逻辑层事件并更新水花粒子
  const evs = drainEvents(state)
  for (let i = 0; i < evs.length; i += 1) {
    const ev = evs[i]!
    if (ev.type === 'stroke') {
      const py = plSy + (ev.side === 'left' ? -14 : 14)
      const col = ev.synced ? THEME.gold : ev.fullPower ? accent(5) : THEME.bad
      particles.burst(PLAYER_SCREEN_X - 8, py, col, ev.synced ? 9 : 5, ev.fullPower ? 95 : 55)
    } else if (ev.type === 'buoyPass') {
      particles.burst(PLAYER_SCREEN_X + 12, plSy, THEME.good, 16, 150)
    } else if (ev.type === 'buoyMiss' || ev.type === 'boundary') {
      particles.burst(PLAYER_SCREEN_X, plSy, THEME.bad, 18, 160)
    } else if (ev.type === 'levelClear' || ev.type === 'win') {
      particles.burst(PLAYER_SCREEN_X + 20, plSy, THEME.gold, 26, 200)
    }
  }
  particles.tick(ctx, paused ? 0 : 16)

  // 浅滩或惩罚红闪描边提醒
  if (state.penaltyTimer > 0) {
    ctx.strokeStyle = 'rgba(247,118,142,' + Math.min(0.85, state.penaltyTimer * 1.5).toFixed(2) + ')'
    ctx.lineWidth = 4
    ctx.strokeRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4)
  } else if (state.offLane) {
    ctx.strokeStyle = 'rgba(255,158,100,0.45)'
    ctx.lineWidth = 2.5
    ctx.strokeRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4)
  }

  ctx.restore()

  // 河道视口外框
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 10)
  ctx.stroke()
}

/**
 * 绘制单侧桨组仪表卡片（含周期条、就绪窗口区与转向提示）。
 * @param ctx - 画布上下文。
 * @param rect - 卡片逻辑矩形。
 * @param title - 卡片标题（如「左桨 [F]」）。
 * @param hint - 底部转向提示。
 * @param bank - 该侧桨组状态。
 */
function drawBankCard(
  ctx: CanvasRenderingContext2D,
  rect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  title: string,
  hint: string,
  bank: DragonboatState['leftBank'],
): void {
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 8)
  ctx.fill()
  ctx.strokeStyle = bank.ready ? THEME.good : bank.lastWeak && bank.anim > 0 ? THEME.bad : THEME.panelEdge
  ctx.lineWidth = bank.ready ? 1.8 : 1
  ctx.stroke()

  ctx.font = '700 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  ctx.fillText(title, rect.x + 12, rect.y + 20)

  ctx.textAlign = 'right'
  let statusText = '蓄力'
  let statusColor: string = THEME.textMuted
  if (bank.ready) {
    statusText = '就绪'
    statusColor = THEME.good
  } else if (bank.lastWeak && bank.anim > 0) {
    statusText = '疲软'
    statusColor = THEME.bad
  }
  ctx.fillStyle = statusColor
  ctx.fillText(statusText, rect.x + rect.w - 12, rect.y + 20)

  // 划桨周期条（右侧绿色底标示满力就绪区）
  const bx = rect.x + 12
  const by = rect.y + 34
  const bw = rect.w - 24
  const bh = 16
  ctx.fillStyle = '#121420'
  roundRectPath(ctx, bx, by, bw, bh, 5)
  ctx.fill()

  const readyFrac = BANK_READY_TIME / BANK_CYCLE_MAX
  const readyX = bx + bw * readyFrac
  ctx.fillStyle = 'rgba(158,206,106,0.22)'
  ctx.fillRect(readyX, by + 1, bx + bw - readyX - 1, bh - 2)

  const fillFrac = Math.max(0, Math.min(1, bank.t / BANK_CYCLE_MAX))
  ctx.fillStyle = bank.ready ? THEME.good : bank.lastWeak ? THEME.bad : accent(0)
  if (fillFrac > 0.01) {
    roundRectPath(ctx, bx, by, bw * fillFrac, bh, 5)
    ctx.fill()
  }

  // 就绪门槛刻度线
  ctx.strokeStyle = THEME.good
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(readyX, by - 2)
  ctx.lineTo(readyX, by + bh + 2)
  ctx.stroke()

  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText(hint, rect.x + rect.w / 2, rect.y + 70)
}

/**
 * 绘制中央合拍同步值、倍率档位与航向偏角表。
 * @param ctx - 画布上下文。
 * @param state - 游戏状态。
 */
function drawSyncCard(ctx: CanvasRenderingContext2D, state: DragonboatState): void {
  const r = UI_RECTS.syncCard
  const sColor = syncColorOf(state.syncMultiplier)
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 8)
  ctx.fill()
  ctx.strokeStyle = state.syncMultiplier >= 2 ? sColor : THEME.panelEdge
  ctx.lineWidth = state.syncMultiplier >= 2 ? 1.5 : 1
  ctx.stroke()

  ctx.font = '700 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  ctx.fillText('合拍同步', r.x + 12, r.y + 20)

  ctx.textAlign = 'right'
  ctx.fillStyle = sColor
  ctx.fillText('x' + state.syncMultiplier, r.x + r.w - 12, r.y + 20)

  // 同步进度条与 x2 / x3 档位刻度
  const bx = r.x + 12
  const by = r.y + 34
  const bw = r.w - 24
  const bh = 14
  ctx.fillStyle = '#121420'
  roundRectPath(ctx, bx, by, bw, bh, 5)
  ctx.fill()

  const syncW = (Math.max(0, Math.min(100, state.sync)) / 100) * bw
  if (syncW > 1) {
    ctx.fillStyle = sColor
    roundRectPath(ctx, bx, by, syncW, bh, 5)
    ctx.fill()
  }

  ctx.strokeStyle = 'rgba(226,226,238,0.55)'
  ctx.lineWidth = 1
  const x2Tick = bx + (SYNC_X2_THRESHOLD / 100) * bw
  const x3Tick = bx + (SYNC_X3_THRESHOLD / 100) * bw
  ctx.beginPath()
  ctx.moveTo(x2Tick, by - 2)
  ctx.lineTo(x2Tick, by + bh + 2)
  ctx.moveTo(x3Tick, by - 2)
  ctx.lineTo(x3Tick, by + bh + 2)
  ctx.stroke()

  // 底部航向指示与实时船速（右侧锚定）
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('航向', r.x + 12, r.y + 70)

  const yx = r.x + 46
  const yy = r.y + 61
  const yw = 88
  const yh = 10
  ctx.fillStyle = '#121420'
  roundRectPath(ctx, yx, yy, yw, yh, 4)
  ctx.fill()
  const safeRatio = YAW_SYNC_LIMIT / MAX_YAW
  const safeHalf = (yw / 2) * safeRatio
  ctx.fillStyle = 'rgba(158,206,106,0.22)'
  ctx.fillRect(yx + yw / 2 - safeHalf, yy + 1, safeHalf * 2, yh - 2)

  const yawNorm = Math.max(-1, Math.min(1, state.yaw / MAX_YAW))
  const needleX = yx + yw / 2 + yawNorm * (yw / 2 - 3)
  ctx.fillStyle = Math.abs(state.yaw) > YAW_SYNC_LIMIT ? THEME.bad : THEME.text
  ctx.fillRect(needleX - 2, yy - 1, 4, yh + 2)

  ctx.font = '700 12px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillStyle = state.offLane ? THEME.bad : THEME.text
  ctx.fillText(Math.round(state.vx) + 'm/s', r.x + r.w - 12, r.y + 70)
}

/**
 * 绘制竞速进行中的非阻塞顶部浮动播报胶囊（过标 / 晋级 / 警告）。
 * @param ctx - 画布上下文。
 * @param state - 游戏状态。
 */
function drawBanner(ctx: CanvasRenderingContext2D, state: DragonboatState): void {
  const bw = 280
  const bh = 26
  const bx = (VIEW_W - bw) / 2
  const by = 152
  const color = state.bannerKind === 'good' ? THEME.good : state.bannerKind === 'bad' ? THEME.bad : THEME.gold
  ctx.save()
  ctx.globalAlpha = Math.min(1, state.bannerTimer * 1.4)
  ctx.fillStyle = 'rgba(18,20,30,0.92)'
  roundRectPath(ctx, bx, by, bw, bh, 8)
  ctx.fill()
  ctx.strokeStyle = color
  ctx.lineWidth = 1.4
  ctx.stroke()
  ctx.font = '700 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = color
  ctx.fillText(state.bannerText, VIEW_W / 2, by + 17)
  ctx.restore()
}

/**
 * 绘制右上角 60×24「说明」切换按钮（任意状态均可点击开合）。
 * @param ctx - 画布上下文。
 * @param helpOpen - 帮助面板当前是否展开。
 */
function drawHelpButton(ctx: CanvasRenderingContext2D, helpOpen: boolean): void {
  const b = UI_RECTS.helpBtn
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, b.x, b.y, b.w, b.h, 6)
  ctx.fill()
  ctx.strokeStyle = helpOpen ? THEME.gold : THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = helpOpen ? THEME.gold : THEME.text
  ctx.fillText(helpOpen ? '关闭' : '说明', b.x + b.w / 2, b.y + 16)
}

/**
 * 绘制帮助说明弹窗（16px 标题 + 7 行 15px 规则正文），总在渲染函数最末尾调用。
 * @param ctx - 画布上下文。
 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = 'rgba(13,13,20,0.74)'
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)

  const p = UI_RECTS.helpPanel
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, p.x, p.y, p.w, p.h, 12)
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 2
  ctx.stroke()

  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.gold
  ctx.fillText('龙舟竞渡 · 玩法说明', VIEW_W / 2, p.y + 32)

  ctx.strokeStyle = 'rgba(52,52,74,0.9)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(p.x + 24, p.y + 46)
  ctx.lineTo(p.x + p.w - 24, p.y + 46)
  ctx.stroke()

  ctx.font = '15px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, VIEW_W / 2, p.y + 78 + i * 32)
  }

  ctx.font = '600 12px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('点击右上角「关闭」或画布空白处收起', VIEW_W / 2, p.y + p.h - 16)
}

/**
 * 渲染龙舟竞渡完整一帧：背景、HUD、领航与浮标卡、河道竞速场景、底部仪表盘，
 * 按显式状态分支（playing / paused / win / over / help）分发遮罩，并在函数最末尾
 * 绘制帮助面板与 60×24「说明」按钮。
 * @param ctx - 画布 2D 上下文。
 * @param state - 当前游戏状态。
 * @param paused - 是否暂停。
 * @param helpOpen - 帮助面板是否打开。
 */
export function renderDragonboat(
  ctx: CanvasRenderingContext2D,
  state: DragonboatState,
  paused: boolean,
  helpOpen: boolean,
): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawTopHud(ctx, state)
  drawSubHeader(ctx, state)
  drawRiver(ctx, state, paused || helpOpen)
  drawBankCard(ctx, UI_RECTS.leftBank, '左桨 [F]', '连按 F 向右偏航 (↓)', state.leftBank)
  drawSyncCard(ctx, state)
  drawBankCard(ctx, UI_RECTS.rightBank, '右桨 [J]', '连按 J 向左偏航 (↑)', state.rightBank)

  const mode = resolveRenderMode(state, paused, helpOpen)
  switch (mode) {
    case 'playing':
      if (state.bannerTimer > 0 && state.bannerText.length > 0) {
        drawBanner(ctx, state)
      }
      break
    case 'paused':
      drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续竞渡 · R 重开')
      break
    case 'win':
      drawOverlay(
        ctx,
        VIEW_W,
        VIEW_H,
        '龙舟夺魁',
        '五场全胜 · 总分 ' + state.score + ' · 按空格或 R 再战',
        THEME.gold,
      )
      break
    case 'over':
      drawOverlay(
        ctx,
        VIEW_W,
        VIEW_H,
        '挑战失败',
        '第 ' + state.level + ' 场惜败 · 总分 ' + state.score + ' · 按空格或 R 重开',
        THEME.bad,
      )
      break
    case 'help':
      // 帮助面板在下方最末尾绘制，确保压过全部场景与遮罩。
      break
  }

  // 函数最末尾绘制帮助面板与说明按钮，任何状态均可清晰操作。
  if (mode === 'help') {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, mode === 'help')
}
