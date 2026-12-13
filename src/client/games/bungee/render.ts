/**
 * 蹦极救援渲染层：纯 canvas 绘制，无 DOM、无内部状态。侧视峡谷场景包含
 * 左侧崖壁与高台悬臂、风向流线、起跳前绳长深度预览、弹力绳（松弛弧线
 * 与拉伸变色）、摆动抛体预览虚线、待救人员与穿越光环、水面礁石与安全
 * 浮台、顶部 5 张定宽右锚 HUD 卡、底部 3 格状态栏，以及显式分态遮罩
 * （playing / paused / over / win）。右上 60x24 说明按钮在遮罩之后绘制，
 * 帮助面板（help 态）永远画在渲染函数最末尾（最上层），任何阶段均可开合。
 */
import {
  THEME, accent, drawBackground, drawOverlay, glow, noGlow, roundRectPath, spaced,
  type ParticleSystem,
} from '../theme.ts'
import {
  ANCHOR_X, ANCHOR_Y, DECK_Y, GRAVITY, JUMPER_R, LEVEL_COUNT, MAX_CORD,
  MAX_STRETCH, MIN_CORD, START_LIVES, VIEW_H, VIEW_W, WATER_Y, cordBottomY,
  type BungeeState, type BungeeTarget,
} from './engine.ts'

/** 右上角说明按钮矩形（60x24，与 index 层点击命中共用）。 */
export const HELP_RECT = { x: 568, y: 9, w: 60, h: 24 } as const

/** 帮助面板矩形（仅 helpOpen 为真时在最末尾叠加）。 */
const HELP_PANEL = { x: 64, y: 86, w: 512, h: 300 } as const

/** 帮助面板文案（15px、7 行，单行宽均小于 450px）。 */
const HELP_LINES: readonly string[] = [
  '高台起跳前用 ↑/↓ 调节弹力绳长，按空格（或点击）跃入峡谷',
  '绳太短够不到低处目标，绳太长回弹会砸入水底损失生命',
  '弹力绳拉紧回弹后开始摆动，摆向目标时按空格松绳飞出',
  '松绳后变为自由抛体，需救起全部人员并穿过光环',
  '每次跳跃必须落在下方绿色「安全区」浮台内，落水扣一命',
  '共 5 关，目标更深更偏、风力更强，注意根据风向提前松绳',
  'P 暂停 · R 重开 · H 或点右上「说明」开合本面板',
]

/** 绘制顶部单张定宽 HUD 卡：标签左锚、动态数值右锚，跳数不挪位。 */
function drawHudCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  w: number,
  label: string,
  value: string,
  valueColor: string = THEME.text,
): void {
  roundRectPath(ctx, x, 8, w, 26, 6)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText(label, x + 8, 26)
  ctx.textAlign = 'right'
  ctx.fillStyle = valueColor
  ctx.fillText(value, x + w - 8, 26)
}

/** 绘制远山轮廓与随风飘动的空气流线。 */
function drawBackdropAndWind(ctx: CanvasRenderingContext2D, wind: number, t: number): void {
  // 峡谷远景山影。
  ctx.fillStyle = 'rgba(30,30,46,0.55)'
  ctx.beginPath()
  ctx.moveTo(0, WATER_Y)
  ctx.lineTo(0, 210)
  ctx.lineTo(130, 180)
  ctx.lineTo(250, 275)
  ctx.lineTo(410, 235)
  ctx.lineTo(540, 290)
  ctx.lineTo(VIEW_W, 215)
  ctx.lineTo(VIEW_W, WATER_Y)
  ctx.closePath()
  ctx.fill()

  // 动态风向流线（速度与方向直接反映 wind）。
  const absWind = Math.abs(wind)
  if (absWind < 1) return
  const dir = wind > 0 ? 1 : -1
  const speed = 28 + absWind * 1.4
  const streakLen = 22 + absWind * 0.55
  ctx.strokeStyle = wind > 0 ? 'rgba(125,207,255,0.22)' : 'rgba(255,158,100,0.22)'
  ctx.lineWidth = 1.5
  for (let i = 0; i < 8; i += 1) {
    const y = 104 + i * 38
    const span = VIEW_W + streakLen
    const raw = (i * 97 + (t / 1000) * speed * dir) % span
    const x = raw < 0 ? raw + span : raw
    const x0 = x - streakLen
    ctx.beginPath()
    ctx.moveTo(x0, y)
    ctx.lineTo(x, y)
    // 末端小箭头指示风向。
    const tip = dir > 0 ? x : x0
    ctx.moveTo(tip - dir * 5, y - 3)
    ctx.lineTo(tip, y)
    ctx.lineTo(tip - dir * 5, y + 3)
    ctx.stroke()
  }
}

/** 绘制左侧峡谷崖壁、起跳高台与悬臂挂点。 */
function drawCliffAndRig(ctx: CanvasRenderingContext2D): void {
  // 左侧岩壁。
  ctx.fillStyle = '#232333'
  ctx.beginPath()
  ctx.moveTo(0, DECK_Y)
  ctx.lineTo(94, DECK_Y)
  ctx.lineTo(86, 165)
  ctx.lineTo(74, 270)
  ctx.lineTo(82, 360)
  ctx.lineTo(62, WATER_Y)
  ctx.lineTo(0, WATER_Y)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()

  // 崖壁斜撑杆。
  ctx.strokeStyle = 'rgba(224,175,104,0.45)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(86, 128)
  ctx.lineTo(208, DECK_Y - 2)
  ctx.moveTo(88, 102)
  ctx.lineTo(132, DECK_Y + 2)
  ctx.stroke()

  // 高台甲板（x=68..134，y=66..76）。
  roundRectPath(ctx, 68, DECK_Y - 6, 66, 10, 3)
  ctx.fillStyle = '#34384e'
  ctx.fill()
  ctx.strokeStyle = accent(0)
  ctx.lineWidth = 1.5
  ctx.stroke()

  // 顶部悬臂吊梁（延伸至 ANCHOR_X=240）。
  roundRectPath(ctx, 84, DECK_Y - 14, ANCHOR_X - 76, 8, 3)
  ctx.fillStyle = '#322d26'
  ctx.fill()
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 1.5
  ctx.stroke()

  // 悬臂锚点滑轮。
  ctx.fillStyle = THEME.gold
  ctx.beginPath()
  ctx.arc(ANCHOR_X, ANCHOR_Y, 5.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#10101a'
  ctx.lineWidth = 1.5
  ctx.stroke()
}

/** 绘制起跳前绳长弧线与估算最低深度警示线。 */
function drawCordGuide(ctx: CanvasRenderingContext2D, state: BungeeState): void {
  const estY = cordBottomY(state.cordLen)
  const danger = estY + JUMPER_R >= WATER_Y - 6
  const guideColor = danger ? THEME.bad : 'rgba(125,207,255,0.34)'

  ctx.save()
  // 绳自然长度摆弧参考。
  ctx.strokeStyle = 'rgba(226,226,238,0.16)'
  ctx.lineWidth = 1.5
  ctx.setLineDash([4, 6])
  ctx.beginPath()
  ctx.arc(ANCHOR_X, ANCHOR_Y, state.cordLen, Math.PI * 0.14, Math.PI * 0.86)
  ctx.stroke()

  // 估算回弹最低点水平标线。
  const clampedY = Math.min(WATER_Y - 3, estY)
  ctx.strokeStyle = guideColor
  ctx.lineWidth = danger ? 2 : 1.5
  ctx.setLineDash([6, 5])
  ctx.beginPath()
  ctx.moveTo(ANCHOR_X - 74, clampedY)
  ctx.lineTo(ANCHOR_X + 120, clampedY)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.restore()
}

/** 绘制摆动中的短程抛体预览弧线（帮助玩家直觉判断松绳时机）。 */
function drawReleasePreview(ctx: CanvasRenderingContext2D, state: BungeeState): void {
  if (state.aboard || state.phase === 'released') return
  const j = state.jumper
  if (Math.hypot(j.vx, j.vy) < 40) return
  ctx.save()
  ctx.strokeStyle = 'rgba(158,206,106,0.45)'
  ctx.lineWidth = 1.5
  ctx.setLineDash([4, 5])
  ctx.beginPath()
  for (let i = 0; i <= 12; i += 1) {
    const dt = i * 0.045
    const px = j.x + j.vx * dt + 0.5 * state.wind * dt * dt
    const py = j.y + j.vy * dt + 0.5 * GRAVITY * dt * dt
    if (py > WATER_Y) break
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.stroke()
  ctx.setLineDash([])
  ctx.restore()
}

/** 绘制单个救援目标（待救人员浮标或空中穿越光环）。 */
function drawTarget(ctx: CanvasRenderingContext2D, target: BungeeTarget, t: number): void {
  const bob = Math.sin(t / 320 + target.id * 1.7) * 3
  const tx = target.x
  const ty = target.y + bob

  if (target.kind === 'ring') {
    const ringColor = target.captured ? THEME.good : THEME.gold
    ctx.globalAlpha = target.captured ? 0.35 : 0.95
    if (!target.captured) glow(ctx, ringColor, 10)
    ctx.strokeStyle = ringColor
    ctx.lineWidth = 3.5
    ctx.beginPath()
    ctx.ellipse(tx, ty, target.r * 0.62, target.r * 0.96, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'
    ctx.beginPath()
    ctx.ellipse(tx, ty, target.r * 0.42, target.r * 0.72, 0, 0, Math.PI * 2)
    ctx.stroke()
    noGlow(ctx)
    ctx.globalAlpha = 1
    return
  }

  // 待救人员：悬空气球救生吊篮 + 挥手小人。
  const mainColor = target.captured ? THEME.good : accent(6)
  ctx.globalAlpha = target.captured ? 0.32 : 1
  if (!target.captured) {
    const pulse = target.r + 3 + Math.sin(t / 240 + target.id) * 2.5
    ctx.strokeStyle = 'rgba(255,158,100,0.38)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(tx, ty, pulse, 0, Math.PI * 2)
    ctx.stroke()
  }

  // 顶部救生气球。
  ctx.fillStyle = mainColor
  if (!target.captured) glow(ctx, mainColor, 8)
  ctx.beginPath()
  ctx.arc(tx, ty - 14, 7, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)

  // 气球吊绳。
  ctx.strokeStyle = 'rgba(226,226,238,0.65)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(tx, ty - 7)
  ctx.lineTo(tx, ty - 1)
  ctx.stroke()

  // 待救小人头与救生背心。
  ctx.fillStyle = THEME.text
  ctx.beginPath()
  ctx.arc(tx, ty + 1, 4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = mainColor
  roundRectPath(ctx, tx - 5, ty + 5, 10, 9, 3)
  ctx.fill()

  // 已救起勾号。
  if (target.captured) {
    ctx.strokeStyle = THEME.good
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.moveTo(tx - 6, ty + 2)
    ctx.lineTo(tx - 1, ty + 7)
    ctx.lineTo(tx + 8, ty - 4)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

/** 绘制连接锚点与跳跃者的弹力绳（松弛下垂 / 拉伸高亮）。 */
function drawCord(ctx: CanvasRenderingContext2D, state: BungeeState): void {
  if (state.phase === 'released') return
  const j = state.jumper
  const dx = j.x - ANCHOR_X
  const dy = j.y - ANCHOR_Y
  const dist = Math.hypot(dx, dy)
  const stretchRatio = Math.max(0, (dist - state.cordLen) / (state.cordLen * (MAX_STRETCH - 1)))

  ctx.save()
  if (dist <= state.cordLen) {
    // 绳未拉紧：画自然下垂弧线。
    const slack = Math.min(48, (state.cordLen - dist) * 0.45)
    const mx = (ANCHOR_X + j.x) * 0.5
    const my = (ANCHOR_Y + j.y) * 0.5 + slack
    ctx.strokeStyle = 'rgba(125,207,255,0.78)'
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.moveTo(ANCHOR_X, ANCHOR_Y)
    ctx.quadraticCurveTo(mx, my, j.x, j.y)
    ctx.stroke()
  } else {
    // 绳已拉紧并伸长：随张力从青色过渡至金色与珊瑚红。
    const color = stretchRatio > 0.72 ? THEME.bad : stretchRatio > 0.3 ? THEME.gold : accent(5)
    glow(ctx, color, 8)
    ctx.strokeStyle = color
    ctx.lineWidth = 3 - Math.min(1, stretchRatio * 0.7)
    ctx.beginPath()
    ctx.moveTo(ANCHOR_X, ANCHOR_Y)
    ctx.lineTo(j.x, j.y)
    ctx.stroke()
    noGlow(ctx)
  }
  ctx.restore()
}

/** 绘制跳跃者（救援头盔、身体与随速度倾斜的姿态）。 */
function drawJumper(ctx: CanvasRenderingContext2D, state: BungeeState): void {
  const j = state.jumper
  const color = state.phase === 'released' ? THEME.good : accent(5)
  glow(ctx, color, 10)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(j.x, j.y, JUMPER_R, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)

  ctx.strokeStyle = THEME.text
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(j.x, j.y, JUMPER_R, 0, Math.PI * 2)
  ctx.stroke()

  // 头盔护目镜高光。
  ctx.fillStyle = '#10101a'
  ctx.beginPath()
  ctx.arc(j.x + 3, j.y - 2, 3.6, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(226,226,238,0.85)'
  ctx.beginPath()
  ctx.arc(j.x + 4, j.y - 3, 1.3, 0, Math.PI * 2)
  ctx.fill()
}

/** 绘制峡谷水面、两侧险礁与绿色安全浮台。 */
function drawWaterAndZone(ctx: CanvasRenderingContext2D, state: BungeeState, t: number): void {
  // 水面带（y=414..434）。
  ctx.fillStyle = 'rgba(36,78,128,0.58)'
  ctx.fillRect(0, WATER_Y, VIEW_W, 20)
  ctx.strokeStyle = 'rgba(125,207,255,0.48)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  for (let x = 0; x <= VIEW_W; x += 16) {
    const wy = WATER_Y + Math.sin(x * 0.055 + t / 360) * 2.2
    if (x === 0) ctx.moveTo(x, wy)
    else ctx.lineTo(x, wy)
  }
  ctx.stroke()

  // 安全区外的险礁（提醒偏离安全浮台落水即扣命）。
  const rockXs = [95, 148, 205, 258, state.zone.x + state.zone.w + 26, VIEW_W - 22]
  ctx.fillStyle = '#2d2d42'
  for (const rx of rockXs) {
    if (rx >= state.zone.x - 14 && rx <= state.zone.x + state.zone.w + 14) continue
    if (rx < 70 || rx > VIEW_W - 10) continue
    ctx.beginPath()
    ctx.moveTo(rx - 14, WATER_Y + 6)
    ctx.lineTo(rx - 3, WATER_Y - 10)
    ctx.lineTo(rx + 9, WATER_Y - 4)
    ctx.lineTo(rx + 15, WATER_Y + 6)
    ctx.closePath()
    ctx.fill()
  }

  // 安全浮台（绿色高亮着陆区）。
  const z = state.zone
  glow(ctx, THEME.good, 8)
  roundRectPath(ctx, z.x, WATER_Y - 4, z.w, 14, 5)
  ctx.fillStyle = '#234034'
  ctx.fill()
  ctx.strokeStyle = THEME.good
  ctx.lineWidth = 2
  ctx.stroke()
  noGlow(ctx)

  // 浮台两端指示灯柱。
  ctx.fillStyle = THEME.good
  ctx.beginPath()
  ctx.arc(z.x + 8, WATER_Y - 6, 3, 0, Math.PI * 2)
  ctx.arc(z.x + z.w - 8, WATER_Y - 6, 3, 0, Math.PI * 2)
  ctx.fill()

  // 浮台标签（位于 y=428 独立水平带，居中无同排干扰文字）。
  ctx.font = 'bold 11px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.good
  ctx.fillText('安全区', z.x + z.w / 2, WATER_Y + 14)
}

/** 绘制底部三格定宽状态栏（y=440..470，格间与同排文字净距均 >= 20px）。 */
function drawFooter(ctx: CanvasRenderingContext2D, state: BungeeState): void {
  ctx.fillStyle = '#141420'
  ctx.fillRect(0, 434, VIEW_W, VIEW_H - 434)
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(0, 434)
  ctx.lineTo(VIEW_W, 434)
  ctx.stroke()

  // 底部左格：绳长刻度条 [12, 440, 250, 30]。
  roundRectPath(ctx, 12, 440, 250, 30, 6)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('绳长', 20, 460)

  const barX = 56
  const barW = 146
  ctx.fillStyle = 'rgba(226,226,238,0.14)'
  roundRectPath(ctx, barX, 450, barW, 10, 4)
  ctx.fill()
  const ratio = (state.cordLen - MIN_CORD) / (MAX_CORD - MIN_CORD)
  const danger = cordBottomY(state.cordLen) + JUMPER_R >= WATER_Y - 6
  const fillW = Math.max(4, Math.min(1, ratio) * barW)
  ctx.fillStyle = danger ? THEME.bad : accent(5)
  roundRectPath(ctx, barX, 450, fillW, 10, 4)
  ctx.fill()
  // 警戒刻度线（指示过长触水阈值）。
  const safeMaxCord = (WATER_Y - JUMPER_R - 6 - ANCHOR_Y) / 1.115
  const safeMarkX = barX + Math.min(1, Math.max(0, (safeMaxCord - MIN_CORD) / (MAX_CORD - MIN_CORD))) * barW
  ctx.strokeStyle = THEME.bad
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(safeMarkX, 447)
  ctx.lineTo(safeMarkX, 463)
  ctx.stroke()

  ctx.textAlign = 'right'
  ctx.fillStyle = danger ? THEME.bad : THEME.text
  ctx.fillText((state.cordLen / 10).toFixed(1) + 'm', 254, 460)

  // 底部中格：当前物理阶段 [278, 440, 162, 30]。
  roundRectPath(ctx, 278, 440, 162, 30, 6)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('状态', 286, 460)
  const phaseLabel = state.aboard
    ? '待起跳'
    : state.phase === 'fall'
      ? '下落中'
      : state.phase === 'swing'
        ? '摆动中'
        : '自由飞'
  const phaseColor = state.phase === 'released'
    ? THEME.good
    : state.phase === 'swing' && !state.aboard
      ? THEME.gold
      : THEME.text
  ctx.textAlign = 'right'
  ctx.fillStyle = phaseColor
  ctx.fillText(phaseLabel, 432, 460)

  // 底部右格：动态操作提示 [456, 440, 172, 30]。
  roundRectPath(ctx, 456, 440, 172, 30, 6)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  const hint = state.aboard
    ? '↑↓调绳 · 空格起跳'
    : state.phase === 'released'
      ? '落入绿色安全区'
      : '瞄准目标按空格松绳'
  ctx.textAlign = 'center'
  ctx.fillStyle = state.phase === 'swing' && !state.aboard ? THEME.gold : THEME.textMuted
  ctx.fillText(hint, 542, 460)
}

/**
 * 渲染蹦极救援一帧。
 * 显式按状态分支：playing / paused / over / win / help（帮助面板永远在最末尾绘制）。
 * @param ctx - 2D 画布上下文。
 * @param state - 游戏纯数据状态。
 * @param t - 动画时钟毫秒（用于水面波浪、流线与浮标呼吸）。
 * @param particles - 可选粒子池（在遮罩与帮助面板前绘制）。
 * @param dtMs - 粒子步进毫秒数。
 */
export function renderBungee(
  ctx: CanvasRenderingContext2D,
  state: BungeeState,
  t: number,
  particles?: ParticleSystem,
  dtMs = 0,
): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawBackdropAndWind(ctx, state.wind, t)
  drawCliffAndRig(ctx)
  if (state.aboard) drawCordGuide(ctx, state)
  drawReleasePreview(ctx, state)

  for (const target of state.targets) {
    drawTarget(ctx, target, t)
  }
  drawCord(ctx, state)
  drawJumper(ctx, state)
  drawWaterAndZone(ctx, state, t)
  drawFooter(ctx, state)
  if (particles !== undefined) particles.tick(ctx, dtMs)

  // 顶部 5 张定宽右锚 HUD 卡（均位于 y=8..34，与右上 60x24 说明按钮互不重叠）。
  const savedCount = state.targets.filter((item) => item.captured).length
  const windArrow = state.wind > 0 ? '→' : state.wind < 0 ? '←' : '·'
  drawHudCard(ctx, 12, 96, '关卡', (state.level + 1) + '/' + LEVEL_COUNT)
  drawHudCard(
    ctx,
    120,
    96,
    '生命',
    state.lives + '/' + START_LIVES,
    state.lives <= 1 ? THEME.bad : THEME.good,
  )
  drawHudCard(
    ctx,
    228,
    98,
    '救援',
    savedCount + '/' + state.targets.length,
    savedCount === state.targets.length ? THEME.good : THEME.text,
  )
  drawHudCard(
    ctx,
    338,
    104,
    '风力',
    windArrow + Math.abs(state.wind),
    Math.abs(state.wind) >= 36 ? THEME.gold : accent(5),
  )
  drawHudCard(ctx, 454, 102, '得分', String(state.score), THEME.gold)

  // 显式分态渲染分支：paused / win / over / playing。
  if (state.paused) {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续 · 按 H 查看说明')
  } else if (state.over && state.won) {
    drawOverlay(
      ctx,
      VIEW_W,
      VIEW_H,
      '救援全通关',
      '最终得分 ' + state.score + ' · 点击或按 R 重玩',
      THEME.gold,
    )
  } else if (state.over) {
    const reason = state.lastOutcome === 'impact' ? '绳长过长撞击水底' : '未落入安全浮台'
    drawOverlay(
      ctx,
      VIEW_W,
      VIEW_H,
      '救援失败',
      reason + ' · 点击或按 R 重来',
      THEME.bad,
    )
  } else {
    // playing 态：短暂浮动关卡横幅（y=114，远避 HUD 与高台）。
    if (state.bannerTimer > 0 && state.banner.length > 0) {
      ctx.globalAlpha = Math.min(1, state.bannerTimer)
      ctx.font = 'bold 18px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = THEME.gold
      ctx.fillText(spaced(state.banner), VIEW_W / 2, 114)
      ctx.globalAlpha = 1
    }
  }

  // 右上角 60x24 说明按钮（在状态遮罩之后绘制，任何阶段均可点击）。
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = state.helpOpen ? THEME.panelEdge : THEME.panel
  ctx.fill()
  ctx.strokeStyle = state.helpOpen ? THEME.gold : THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText('说明', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + 16)

  // help 态帮助面板：永远绘制在渲染函数最末尾（最上层），任何阶段可开合。
  if (state.helpOpen) {
    ctx.fillStyle = 'rgba(13,13,20,0.68)'
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    roundRectPath(ctx, HELP_PANEL.x, HELP_PANEL.y, HELP_PANEL.w, HELP_PANEL.h, 10)
    ctx.fillStyle = THEME.panel
    ctx.fill()
    ctx.strokeStyle = THEME.panelEdge
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.font = 'bold 16px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.text
    ctx.fillText('蹦极救援 · 玩法说明', VIEW_W / 2, HELP_PANEL.y + 34)
    ctx.font = '500 15px system-ui, sans-serif'
    ctx.fillStyle = THEME.textMuted
    for (let i = 0; i < HELP_LINES.length; i += 1) {
      ctx.fillText(HELP_LINES[i]!, VIEW_W / 2, HELP_PANEL.y + 68 + i * 31)
    }
  }
}
