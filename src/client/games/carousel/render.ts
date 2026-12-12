/**
 * 旋转木马纯画布渲染层：俯视木马转盘、固定半径木马、外圈分值目标环、
 * 骑乘切线指引与飞行拖尾、顶部定宽右锚 HUD、底部三格状态条、显式分态
 * 覆盖层（playing / paused / over / win）及右上 60x24「说明」按钮。
 * 帮助面板（help 态，15-16px，7 行）始终在渲染函数最末尾绘制（最上层）。
 */
import {
  THEME,
  accent,
  drawBackground,
  drawOverlay,
  glow,
  noGlow,
  roundRectPath,
  type ParticleSystem,
} from '../theme.ts'
import {
  ARENA_R,
  BALL_R,
  CAROUSEL_R,
  CX,
  CY,
  HORSES,
  HORSE_R,
  INNER_HORSE_R,
  LEVEL_COUNT,
  VIEW_H,
  VIEW_W,
  horsePosition,
  type CarouselState,
  type Hoop,
  type HorseSlot,
  type Projectile,
} from './engine.ts'

/** 矩形区域描述。 */
export interface UiRect {
  /** 左上角 x。 */
  x: number
  /** 左上角 y。 */
  y: number
  /** 矩形宽度。 */
  w: number
  /** 矩形高度。 */
  h: number
}

/** 右上角 60x24 说明按钮矩形（index 层命中测试共用）。 */
export const HELP_RECT: UiRect = { x: 568, y: 9, w: 60, h: 24 }

/** 帮助面板矩形（仅 helpOpen 为真时绘于最末尾，与顶栏/底栏无重叠）。 */
const HELP_PANEL: UiRect = { x: 64, y: 84, w: 512, h: 304 }

/** 顶栏定宽 HUD 卡片坐标（均位于 y=8..34，相邻净距 12px）。 */
const HUD_LEVEL: UiRect = { x: 12, y: 8, w: 108, h: 26 }
const HUD_HITS: UiRect = { x: 132, y: 8, w: 122, h: 26 }
const HUD_BUDGET: UiRect = { x: 266, y: 8, w: 122, h: 26 }
const HUD_SCORE: UiRect = { x: 400, y: 8, w: 156, h: 26 }

/** 底栏三格状态条坐标（均位于 y=480..510，相邻净距 12px）。 */
const FOOT_SPIN: UiRect = { x: 12, y: 480, w: 196, h: 30 }
const FOOT_REV: UiRect = { x: 220, y: 480, w: 196, h: 30 }
const FOOT_TIP: UiRect = { x: 428, y: 480, w: 200, h: 30 }

/** 帮助面板说明文案（15px，7 行 <= 8 行）。 */
const HELP_LINES: readonly string[] = [
  '空格 / 点击画布：将圆球沿当前圆周切线方向甩出',
  '脱手速度 = 角速度 × 半径，脱手后严格沿直线匀速飞行',
  '圆球落入外圈目标环得分：环越小、距离越远分值越高',
  '未命中任何环则飞出界外不计分，每发消耗 1 颗余球',
  '共 5 关：转速逐关加快，且旋转方向会在关中定时反转',
  '余球耗尽前凑齐目标命中数即可过关（结余球加奖励分）',
  'P 暂停 · R 重开 · H 或点击右上「说明」开合本面板',
]

/** 根据目标环分值选择强调色。 */
function hoopColor(points: number): string {
  if (points >= 190) return THEME.gold
  if (points >= 130) return accent(5)
  return accent(0)
}

/** 绘制赛场背景圆盘、距离刻度环与越界虚线圆。 */
function drawArena(ctx: CanvasRenderingContext2D): void {
  ctx.save()
  // 赛场底盘。
  ctx.beginPath()
  ctx.arc(CX, CY, ARENA_R, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(26, 26, 40, 0.52)'
  ctx.fill()

  // 两条辅助测距细环（帮助玩家目测远近分值带）。
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(226, 226, 238, 0.07)'
  ctx.beginPath()
  ctx.arc(CX, CY, 142, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(CX, CY, 178, 0, Math.PI * 2)
  ctx.stroke()

  // 赛场外沿虚线界。
  ctx.setLineDash([6, 6])
  ctx.lineWidth = 1.5
  ctx.strokeStyle = 'rgba(122, 162, 247, 0.28)'
  ctx.beginPath()
  ctx.arc(CX, CY, ARENA_R, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.restore()
}

/** 绘制单个外圈目标环（未命中显示分值，已命中显示绿色对勾）。 */
function drawHoop(ctx: CanvasRenderingContext2D, hoop: Hoop): void {
  ctx.save()
  if (hoop.hit) {
    ctx.beginPath()
    ctx.arc(hoop.x, hoop.y, hoop.r, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(158, 206, 106, 0.18)'
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = THEME.good
    ctx.globalAlpha = 0.65
    ctx.stroke()
    // 图形对勾（不占文字带宽）。
    const s = hoop.r * 0.42
    ctx.beginPath()
    ctx.moveTo(hoop.x - s * 0.9, hoop.y + s * 0.05)
    ctx.lineTo(hoop.x - s * 0.15, hoop.y + s * 0.75)
    ctx.lineTo(hoop.x + s * 0.95, hoop.y - s * 0.65)
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = THEME.good
    ctx.globalAlpha = 0.9
    ctx.stroke()
    ctx.restore()
    return
  }

  const col = hoopColor(hoop.points)
  glow(ctx, col, 8)
  ctx.beginPath()
  ctx.arc(hoop.x, hoop.y, hoop.r, 0, Math.PI * 2)
  ctx.fillStyle = col
  ctx.globalAlpha = 0.13
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.lineWidth = 3
  ctx.strokeStyle = col
  ctx.stroke()
  noGlow(ctx)

  // 内圈高光细边。
  ctx.beginPath()
  ctx.arc(hoop.x, hoop.y, Math.max(4, hoop.r - 4.5), 0, Math.PI * 2)
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(226, 226, 238, 0.22)'
  ctx.stroke()

  // 居中分值数字（同排环心水平距 >= 56px，净距 >= 34px）。
  ctx.font = '700 11px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = THEME.text
  ctx.fillText(String(hoop.points), hoop.x, hoop.y + 0.5)
  ctx.restore()
}

/** 绘制一匹俯视视角木马（车头指向当前切线运动方向）。 */
function drawHorse(ctx: CanvasRenderingContext2D, slot: HorseSlot, angle: number, dir: 1 | -1): void {
  const theta = angle + slot.offset
  const pos = horsePosition(theta, slot.radius)
  // 切线前进方位角：dir=1 时朝 theta + π/2，dir=-1 时朝 theta - π/2。
  const heading = theta + dir * (Math.PI / 2)
  const bodyColor = accent(slot.colorIndex)

  ctx.save()
  ctx.translate(pos.x, pos.y)
  ctx.rotate(heading)

  if (slot.isPlayer) {
    glow(ctx, THEME.gold, 10)
  }

  // 马尾（后方小绒簇）。
  ctx.beginPath()
  ctx.ellipse(-12, 0, 4.5, 2.6, 0, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(226, 226, 238, 0.72)'
  ctx.fill()

  // 马身（俯视椭圆）。
  ctx.beginPath()
  ctx.ellipse(-1, 0, 11.5, 5.8, 0, 0, Math.PI * 2)
  ctx.fillStyle = bodyColor
  ctx.fill()
  ctx.lineWidth = slot.isPlayer ? 1.8 : 1
  ctx.strokeStyle = slot.isPlayer ? THEME.gold : 'rgba(16, 16, 26, 0.7)'
  ctx.stroke()

  // 马头与鬃毛（朝向切线前方 +x）。
  ctx.beginPath()
  ctx.ellipse(10.5, 0, 4.8, 3.3, 0, 0, Math.PI * 2)
  ctx.fillStyle = THEME.text
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(4, 0)
  ctx.lineTo(10, 0)
  ctx.lineWidth = 2
  ctx.strokeStyle = bodyColor
  ctx.stroke()

  // 中央铜杆顶帽（非玩家木马显示铜杆，玩家木马在鞍座托球）。
  ctx.beginPath()
  ctx.arc(0, 0, slot.isPlayer ? 4.2 : 2.4, 0, Math.PI * 2)
  ctx.fillStyle = slot.isPlayer ? THEME.gold : THEME.panel
  ctx.fill()
  noGlow(ctx)
  ctx.restore()
}

/** 绘制中央旋转木马转盘、顶棚条纹、轨道圈、木马与中心转向箭标。 */
function drawCarousel(ctx: CanvasRenderingContext2D, state: CarouselState, t: number): void {
  const warn = state.phase === 'playing' && state.reverseTimer <= 1.2
  const warnPulse = warn && Math.floor(t / 110) % 2 === 0
  const flash = state.reverseFlash > 0

  ctx.save()
  // 转盘 12 瓣彩色条纹顶棚。
  const wedges = 12
  const stepAng = (Math.PI * 2) / wedges
  for (let i = 0; i < wedges; i += 1) {
    const a0 = state.angle + i * stepAng
    const a1 = a0 + stepAng
    ctx.beginPath()
    ctx.moveTo(CX, CY)
    ctx.arc(CX, CY, CAROUSEL_R, a0, a1)
    ctx.closePath()
    ctx.fillStyle = i % 2 === 0 ? '#24253a' : '#2e2438'
    ctx.fill()
  }

  // 径向顶棚骨架线。
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(224, 175, 104, 0.22)'
  for (let i = 0; i < wedges; i += 1) {
    const a = state.angle + i * stepAng
    ctx.beginPath()
    ctx.moveTo(CX, CY)
    ctx.lineTo(CX + Math.cos(a) * CAROUSEL_R, CY + Math.sin(a) * CAROUSEL_R)
    ctx.stroke()
  }

  // 内外两圈木马固定轨道环。
  ctx.lineWidth = 1.2
  ctx.strokeStyle = 'rgba(226, 226, 238, 0.16)'
  ctx.beginPath()
  ctx.arc(CX, CY, INNER_HORSE_R, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(CX, CY, HORSE_R, 0, Math.PI * 2)
  ctx.stroke()

  // 转盘外檐金边（临近反转或刚反转时脉冲高亮）。
  const rimColor = flash ? THEME.bad : warnPulse ? THEME.gold : accent(3)
  if (flash || warnPulse) glow(ctx, rimColor, 12)
  ctx.lineWidth = 3
  ctx.strokeStyle = rimColor
  ctx.beginPath()
  ctx.arc(CX, CY, CAROUSEL_R, 0, Math.PI * 2)
  ctx.stroke()
  noGlow(ctx)

  // 6 匹固定半径木马。
  for (let i = 0; i < HORSES.length; i += 1) {
    drawHorse(ctx, HORSES[i]!, state.angle, state.dir)
  }

  // 中央转轴穹顶与纯图形旋转方向箭头。
  ctx.beginPath()
  ctx.arc(CX, CY, 22, 0, Math.PI * 2)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = flash ? THEME.bad : warn ? THEME.gold : THEME.panelEdge
  ctx.stroke()

  // 中心方向弧形箭头（顺时针 / 逆时针）。
  const arcR = 11
  const arrowCol = flash ? THEME.bad : warn ? THEME.gold : accent(5)
  ctx.lineWidth = 2.2
  ctx.strokeStyle = arrowCol
  ctx.beginPath()
  if (state.dir === 1) {
    ctx.arc(CX, CY, arcR, -Math.PI * 0.75, Math.PI * 0.55, false)
  } else {
    ctx.arc(CX, CY, arcR, Math.PI * 0.75, -Math.PI * 0.55, true)
  }
  ctx.stroke()

  // 箭头尖端。
  const tipAng = state.dir === 1 ? Math.PI * 0.55 : -Math.PI * 0.55
  const tx = CX + Math.cos(tipAng) * arcR
  const ty = CY + Math.sin(tipAng) * arcR
  const tanX = -Math.sin(tipAng) * state.dir
  const tanY = Math.cos(tipAng) * state.dir
  const radX = Math.cos(tipAng)
  const radY = Math.sin(tipAng)
  ctx.beginPath()
  ctx.moveTo(tx + tanX * 3.5, ty + tanY * 3.5)
  ctx.lineTo(tx - tanX * 3.5 + radX * 3.5, ty - tanY * 3.5 + radY * 3.5)
  ctx.lineTo(tx - tanX * 3.5 - radX * 3.5, ty - tanY * 3.5 - radY * 3.5)
  ctx.closePath()
  ctx.fillStyle = arrowCol
  ctx.fill()
  ctx.restore()
}

/** 绘制骑乘在主座木马上的待发圆球与短切线方向引导虚线。 */
function drawRidingBall(ctx: CanvasRenderingContext2D, state: CarouselState): void {
  const pos = horsePosition(state.angle, HORSE_R)
  const ux = -Math.sin(state.angle) * state.dir
  const uy = Math.cos(state.angle) * state.dir

  ctx.save()
  // 短切线方向指引（提示切线物理，不延伸到目标环以保留瞄准乐趣）。
  const guideLen = 48
  const gx = pos.x + ux * guideLen
  const gy = pos.y + uy * guideLen
  ctx.setLineDash([4, 4])
  ctx.lineWidth = 1.8
  ctx.strokeStyle = 'rgba(224, 175, 104, 0.72)'
  ctx.beginPath()
  ctx.moveTo(pos.x + ux * (BALL_R + 2), pos.y + uy * (BALL_R + 2))
  ctx.lineTo(gx, gy)
  ctx.stroke()
  ctx.setLineDash([])

  // 切线引导小箭头。
  const nx = -uy
  const ny = ux
  ctx.beginPath()
  ctx.moveTo(gx + ux * 5, gy + uy * 5)
  ctx.lineTo(gx - ux * 3 + nx * 3.5, gy - uy * 3 + ny * 3.5)
  ctx.lineTo(gx - ux * 3 - nx * 3.5, gy - uy * 3 - ny * 3.5)
  ctx.closePath()
  ctx.fillStyle = THEME.gold
  ctx.fill()

  // 骑乘圆球本体。
  glow(ctx, THEME.gold, 10)
  ctx.beginPath()
  ctx.arc(pos.x, pos.y, BALL_R, 0, Math.PI * 2)
  ctx.fillStyle = THEME.gold
  ctx.fill()
  noGlow(ctx)
  ctx.beginPath()
  ctx.arc(pos.x - 2, pos.y - 2, 2.4, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)'
  ctx.fill()
  ctx.restore()
}

/** 绘制脱手后直线飞行的圆球与渐隐彗尾。 */
function drawProjectile(ctx: CanvasRenderingContext2D, ball: Projectile): void {
  ctx.save()
  const n = ball.trail.length
  for (let i = 1; i < n; i += 1) {
    const p0 = ball.trail[i - 1]!
    const p1 = ball.trail[i]!
    const ratio = i / n
    ctx.strokeStyle = THEME.gold
    ctx.globalAlpha = ratio * 0.65
    ctx.lineWidth = Math.max(1.5, ratio * 6)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    ctx.lineTo(p1.x, p1.y)
    ctx.stroke()
  }
  ctx.globalAlpha = 1

  glow(ctx, THEME.gold, 14)
  ctx.beginPath()
  ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2)
  ctx.fillStyle = '#fff5d6'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = THEME.gold
  ctx.stroke()
  noGlow(ctx)
  ctx.restore()
}

/** 绘制单张定宽 HUD 卡片：左锚标签、右锚动态数值（变长不跳动）。 */
function drawHudCard(
  ctx: CanvasRenderingContext2D,
  rect: UiRect,
  label: string,
  value: string,
  valueColor: string = THEME.text,
): void {
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 6)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()

  ctx.textBaseline = 'alphabetic'
  ctx.font = '600 13px system-ui, sans-serif'
  const baseline = rect.y + Math.round(rect.h * 0.68)
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText(label, rect.x + 8, baseline)
  ctx.textAlign = 'right'
  ctx.fillStyle = valueColor
  ctx.fillText(value, rect.x + rect.w - 8, baseline)
}

/** 绘制顶栏 4 张定宽 HUD 卡片（与右上 60x24 说明按钮互不重叠）。 */
function drawTopHud(ctx: CanvasRenderingContext2D, state: CarouselState): void {
  drawHudCard(ctx, HUD_LEVEL, '关卡', String(state.level) + '/' + String(LEVEL_COUNT))
  drawHudCard(
    ctx,
    HUD_HITS,
    '命中',
    String(state.hits) + '/' + String(state.targetHits),
    state.hits >= state.targetHits ? THEME.good : THEME.text,
  )
  drawHudCard(
    ctx,
    HUD_BUDGET,
    '余球',
    String(state.budget),
    state.budget <= 1 && state.ball === null ? THEME.bad : THEME.text,
  )
  drawHudCard(ctx, HUD_SCORE, '得分', String(state.score), THEME.gold)
}

/** 绘制底栏三格定宽状态条（转速/方向、转向倒计时、当前动态提示）。 */
function drawFooter(ctx: CanvasRenderingContext2D, state: CarouselState): void {
  const dirLabel = state.dir === 1 ? '顺时针 ' : '逆时针 '
  drawHudCard(
    ctx,
    FOOT_SPIN,
    '转速',
    dirLabel + state.omega.toFixed(1),
    state.reverseFlash > 0 ? THEME.bad : accent(5),
  )
  drawHudCard(
    ctx,
    FOOT_REV,
    '转向',
    state.reverseTimer.toFixed(1) + 's',
    state.reverseTimer <= 1.2 ? THEME.gold : THEME.text,
  )

  // 底栏右格：居中单段提示（与中格右锚值净距 >= 70px）。
  roundRectPath(ctx, FOOT_TIP.x, FOOT_TIP.y, FOOT_TIP.w, FOOT_TIP.h, 6)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()

  let tipText: string
  let tipColor: string = THEME.textMuted
  if (state.bannerTimer > 0 && state.banner.length > 0) {
    tipText = state.banner
    tipColor = THEME.gold
  } else if (state.reverseTimer <= 1.2) {
    tipText = '即将反转方向!'
    tipColor = THEME.gold
  } else if (state.ball !== null) {
    tipText = '圆球飞行中'
    tipColor = accent(5)
  } else {
    tipText = '空格切线脱手'
  }
  ctx.textBaseline = 'alphabetic'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = tipColor
  ctx.fillText(tipText, FOOT_TIP.x + FOOT_TIP.w / 2, FOOT_TIP.y + 20)
}

/** 绘制右上角 60x24「说明」切换按钮。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, helpOpen: boolean): void {
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = helpOpen ? THEME.panelEdge : THEME.panel
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = helpOpen ? THEME.gold : THEME.panelEdge
  ctx.stroke()
  ctx.textBaseline = 'alphabetic'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText('说明', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + 16)
}

/** 绘制帮助面板（15-16px，7 行），由主渲染函数最末尾调用以保证始终置顶。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = 'rgba(13, 13, 20, 0.68)'
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)

  roundRectPath(ctx, HELP_PANEL.x, HELP_PANEL.y, HELP_PANEL.w, HELP_PANEL.h, 10)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = THEME.gold
  ctx.stroke()

  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('旋转木马 · 玩法说明', VIEW_W / 2, HELP_PANEL.y + 36)

  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, VIEW_W / 2, HELP_PANEL.y + 74 + i * 32)
  }
}

/**
 * 渲染旋转木马完整一帧。
 * 显式按状态分支渲染：playing / paused / over / win / help，
 * 且帮助面板固定在函数最末尾绘制，确保永远处于最上层。
 * @param ctx - 2D 渲染上下文。
 * @param state - 游戏纯数据状态。
 * @param t - 动画时钟毫秒（用于反转预警脉冲）。
 * @param particles - 可选共享粒子系统。
 * @param dtMs - 粒子步进毫秒数。
 */
export function renderCarousel(
  ctx: CanvasRenderingContext2D,
  state: CarouselState,
  t = 0,
  particles?: ParticleSystem,
  dtMs = 0,
): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawArena(ctx)

  for (let i = 0; i < state.hoops.length; i += 1) {
    drawHoop(ctx, state.hoops[i]!)
  }

  drawCarousel(ctx, state, t)

  if (state.ball !== null) {
    drawProjectile(ctx, state.ball)
  } else if (state.phase === 'playing' && state.budget > 0) {
    drawRidingBall(ctx, state)
  }

  if (particles !== undefined) {
    particles.tick(ctx, dtMs)
  }

  drawTopHud(ctx, state)
  drawFooter(ctx, state)

  // 显式分态渲染：paused / over / win / playing。
  if (state.paused) {
    drawOverlay(
      ctx,
      VIEW_W,
      VIEW_H,
      '已暂停',
      '按 P 继续 · 按 R 重开 · H 查看说明',
    )
  } else if (state.phase === 'over') {
    drawOverlay(
      ctx,
      VIEW_W,
      VIEW_H,
      '余球耗尽',
      '第 ' + String(state.level) + ' 关命中 ' + String(state.hits) + '/' + String(state.targetHits) + ' · 得分 ' + String(state.score) + ' · 空格或 R 重开',
      THEME.bad,
    )
  } else if (state.phase === 'win') {
    drawOverlay(
      ctx,
      VIEW_W,
      VIEW_H,
      '全部通关',
      '5 关全破 · 总分 ' + String(state.score) + ' · 空格或 R 再玩一局',
      THEME.gold,
    )
  } else if (state.phase === 'playing') {
    // 进行态不叠加遮罩，保持赛场与切线视野清晰。
  }

  // 右上 60x24「说明」按钮在状态遮罩之后绘制，任何阶段均可见可点。
  drawHelpButton(ctx, state.helpOpen)

  // 帮助面板（help 态）：始终置于渲染函数最末尾（最上层）。
  if (state.helpOpen) {
    drawHelpPanel(ctx)
  }
}
