/**
 * 拆楼摆球渲染层：纯 canvas 绘制，无 DOM、无内部状态。侧视工地场景包含
 * 吊车塔身与吊臂、拉球弧线与蓄力预览、编号耐久方块（受裂显示裂纹）、
 * 飞溅碎块、右侧受保护邻居住房、顶部定宽右锚 HUD、底部三格状态条，以及
 * 显式分态遮罩（playing / paused / over / win）。右上 60x24 说明按钮在遮
 * 罩之后绘制，帮助面板永远在渲染函数最末尾（最上层），任何阶段可开合。
 */
import {
  THEME, accent, drawBackground, drawOverlay, glow, noGlow, roundRectPath, spaced,
  type ParticleSystem,
} from '../theme.ts'
import {
  BALL_R, GROUND_Y, HOUSE_HITS_MAX, LEVEL_COUNT, MAX_AIM, MIN_AIM, PIVOT_X,
  PIVOT_Y, VIEW_H, VIEW_W, ballPos, demolishedRatio, levelDef,
  type Block, type WreckingState,
} from './engine.ts'

/** 说明按钮矩形（60x24，右上角；index 层命中测试共用）。 */
export const HELP_RECT = { x: 570, y: 9, w: 60, h: 24 } as const

/** 帮助面板矩形（仅打开时叠加于最上层）。 */
const HELP_PANEL = { x: 70, y: 88, w: 500, h: 296 } as const

/** 帮助面板行文案（15px、7 行，单行宽均小于 430px）。 */
const HELP_LINES: readonly string[] = [
  '按住鼠标向后拉起摆球（或长按空格蓄力），松手摆出砸楼',
  '方块数字为耐久：动能达阈值才击裂或击碎，每次撞击耗能',
  '优先砸底层支撑块，上方失稳方块会坠落并砸伤落点',
  '摆次用尽前拆到目标比例即过关，共 5 关难度递进',
  '右侧标有「禁撞」的邻房受保护：误撞扣分，撞满 3 次失败',
  '键盘可用 ←/→ 调角，长按空格蓄力、松手出球',
  'P 暂停 · R 重开 · H 或点右上「说明」开合本面板',
]

/** 失败原因说明文案。 */
const REASON_TEXT: Record<string, string> = {
  swings: '摆次用尽未达拆除目标',
  house: '误撞邻居住房满 3 次',
}

/** 交互态瞄准预览（由 index 层传入，无拖拽时 pulling 为 false）。 */
export interface AimPreview {
  /** 是否正在拉球蓄力。 */
  pulling: boolean
  /** 当前预瞄角度（度）。 */
  aimDeg: number
  /** 当前蓄力比例 0..1。 */
  power: number
}

/** 根据方块剩余耐久挑主题色。 */
function blockColor(hp: number): string {
  if (hp <= 1) return accent(2)
  if (hp === 2) return accent(5)
  if (hp === 3) return accent(0)
  if (hp === 4) return accent(3)
  if (hp === 5) return accent(6)
  return accent(4)
}

/** 绘制顶部单张定宽 HUD 卡片：标签左锚、动态数值右锚，变化不挪位。 */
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

/** 绘制工地吊车塔身、底座与顶部吊臂。 */
function drawCrane(ctx: CanvasRenderingContext2D): void {
  // 底座配重。
  ctx.fillStyle = '#2c2c3e'
  roundRectPath(ctx, 8, GROUND_Y - 16, 36, 16, 3)
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()

  // 左侧桁架塔身（x=14..28，与最大拉球位 x>=31 无重叠）。
  ctx.strokeStyle = 'rgba(224,175,104,0.65)'
  ctx.lineWidth = 2
  ctx.strokeRect(14, 52, 14, GROUND_Y - 68)
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let y = 66; y < GROUND_Y - 20; y += 22) {
    ctx.moveTo(14, y)
    ctx.lineTo(28, y + 22)
    ctx.moveTo(28, y)
    ctx.lineTo(14, y + 22)
  }
  ctx.stroke()

  // 顶部横梁吊臂（y=50..60）。
  ctx.fillStyle = '#302b24'
  roundRectPath(ctx, 12, 50, PIVOT_X + 6, 10, 3)
  ctx.fill()
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 1.5
  ctx.stroke()

  // 斜拉加固钢索。
  ctx.strokeStyle = 'rgba(226,226,238,0.25)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(28, 124)
  ctx.lineTo(160, 60)
  ctx.stroke()

  // 悬点滑轮。
  ctx.fillStyle = THEME.gold
  ctx.beginPath()
  ctx.arc(PIVOT_X, PIVOT_Y, 5, 0, Math.PI * 2)
  ctx.fill()
}

/** 绘制拉球引导弧线与释放后的预期前摆弧线。 */
function drawArcGuide(ctx: CanvasRenderingContext2D, aim: AimPreview, showPull: boolean): void {
  // 静态背景摆弧参考（低透明度）。
  ctx.save()
  ctx.strokeStyle = 'rgba(226,226,238,0.12)'
  ctx.lineWidth = 1.5
  ctx.setLineDash([4, 6])
  ctx.beginPath()
  const minRad = (-MAX_AIM * Math.PI) / 180
  const maxRad = (34 * Math.PI) / 180
  for (let i = 0; i <= 28; i += 1) {
    const th = minRad + ((maxRad - minRad) * i) / 28
    const pt = ballPos(th)
    if (i === 0) ctx.moveTo(pt.x, pt.y)
    else ctx.lineTo(pt.x, pt.y)
  }
  ctx.stroke()

  // 正在蓄力时高亮显示拉起段与前冲段弧线。
  if (showPull) {
    const pullRad = (-aim.aimDeg * Math.PI) / 180
    const reachRad = ((aim.aimDeg * (0.65 + aim.power * 0.5)) * Math.PI) / 180
    ctx.strokeStyle = aim.power > 0.8 ? THEME.gold : accent(5)
    ctx.lineWidth = 2
    ctx.setLineDash([6, 5])
    ctx.beginPath()
    for (let i = 0; i <= 20; i += 1) {
      const th = pullRad + ((reachRad - pullRad) * i) / 20
      const pt = ballPos(th)
      if (i === 0) ctx.moveTo(pt.x, pt.y)
      else ctx.lineTo(pt.x, pt.y)
    }
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.restore()
}

/** 绘制一块楼体编号方块（带受损裂纹与居中耐久数字）。 */
function drawBlock(ctx: CanvasRenderingContext2D, b: Block): void {
  const left = b.x - b.w / 2
  const top = b.y - b.h / 2
  const color = blockColor(b.hp)
  roundRectPath(ctx, left, top, b.w, b.h, 4)
  ctx.fillStyle = color
  ctx.globalAlpha = b.state === 'falling' ? 0.92 : 0.84
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.strokeStyle = 'rgba(16,16,26,0.75)'
  ctx.lineWidth = 1.5
  ctx.stroke()

  // 耐久受损时绘制裂纹线。
  if (b.hp < b.maxHp) {
    ctx.strokeStyle = 'rgba(16,16,26,0.85)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(left + 5, top + 4)
    ctx.lineTo(b.x - 2, b.y)
    ctx.lineTo(left + b.w - 6, top + b.h - 4)
    ctx.stroke()
  }

  // 居中耐久数字（相邻列中心距 30px，单字宽约 7px，同排净距 >= 23px）。
  ctx.font = 'bold 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#10101a'
  ctx.fillText(String(b.hp), b.x, b.y + 4)
}

/** 绘制右侧受保护邻居住房（屋顶、窗格、禁撞标牌与剩余容忍点）。 */
function drawHouse(ctx: CanvasRenderingContext2D, state: WreckingState, t: number): void {
  const h = state.house
  const recentHit = state.time - state.houseHitAt < 0.35
  const flash = recentHit && Math.floor(t / 70) % 2 === 0
  const border = flash || state.houseHits >= HOUSE_HITS_MAX ? THEME.bad : THEME.good

  // 屋身。
  roundRectPath(ctx, h.x, h.y, h.w, h.h, 4)
  ctx.fillStyle = flash ? 'rgba(247,118,142,0.28)' : '#222c33'
  ctx.fill()
  ctx.strokeStyle = border
  ctx.lineWidth = 2
  ctx.stroke()

  // 尖顶屋檐。
  ctx.beginPath()
  ctx.moveTo(h.x - 6, h.y + 2)
  ctx.lineTo(h.x + h.w / 2, h.y - 26)
  ctx.lineTo(h.x + h.w + 6, h.y + 2)
  ctx.closePath()
  ctx.fillStyle = flash ? THEME.bad : '#334852'
  ctx.fill()
  ctx.strokeStyle = border
  ctx.lineWidth = 1.5
  ctx.stroke()

  // 「禁撞」保护标识。
  roundRectPath(ctx, h.x + 12, h.y + 10, h.w - 24, 18, 4)
  ctx.fillStyle = 'rgba(16,16,26,0.75)'
  ctx.fill()
  ctx.font = 'bold 11px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = border
  ctx.fillText('禁撞', h.x + h.w / 2, h.y + 23)

  // 两排小窗格。
  ctx.fillStyle = 'rgba(224,175,104,0.45)'
  ctx.fillRect(h.x + 12, h.y + 38, 16, 16)
  ctx.fillRect(h.x + 40, h.y + 38, 16, 16)
  ctx.fillRect(h.x + 12, h.y + 64, 16, 16)
  ctx.fillRect(h.x + 40, h.y + 64, 16, 16)

  // 房门。
  ctx.fillStyle = '#181c24'
  ctx.fillRect(h.x + 25, h.y + 88, 18, 24)

  // 顶部容忍度指示点（3 颗绿点，每撞灭一颗变红）。
  for (let i = 0; i < HOUSE_HITS_MAX; i += 1) {
    const intact = i < HOUSE_HITS_MAX - state.houseHits
    ctx.fillStyle = intact ? THEME.good : THEME.bad
    ctx.beginPath()
    ctx.arc(h.x + h.w / 2 + (i - 1) * 12, h.y - 34, 3.5, 0, Math.PI * 2)
    ctx.fill()
  }
}

/** 绘制钢索与铁球摆锤。 */
function drawBall(ctx: CanvasRenderingContext2D, bx: number, by: number, activeGlow: boolean): void {
  ctx.strokeStyle = 'rgba(226,226,238,0.72)'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.moveTo(PIVOT_X, PIVOT_Y)
  ctx.lineTo(bx, by)
  ctx.stroke()

  if (activeGlow) glow(ctx, THEME.gold, 12)
  ctx.fillStyle = '#4a5268'
  ctx.beginPath()
  ctx.arc(bx, by, BALL_R, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)

  // 金属高光与外圈。
  ctx.strokeStyle = activeGlow ? THEME.gold : '#9aa5ce'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(bx, by, BALL_R, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = 'rgba(226,226,238,0.45)'
  ctx.beginPath()
  ctx.arc(bx - 5, by - 5, 4.5, 0, Math.PI * 2)
  ctx.fill()
}

/** 绘制地面与底部三格状态条（定宽/右锚，格间与同排文字净距均 >= 20px）。 */
function drawGroundAndFooter(ctx: CanvasRenderingContext2D, state: WreckingState, aim: AimPreview): void {
  // 地面带（y=416..480）。
  ctx.fillStyle = '#191926'
  ctx.fillRect(0, GROUND_Y, VIEW_W, VIEW_H - GROUND_Y)
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, GROUND_Y)
  ctx.lineTo(VIEW_W, GROUND_Y)
  ctx.stroke()

  // 工地警示斜纹带（y=418..426）。
  ctx.fillStyle = 'rgba(224,175,104,0.18)'
  for (let x = 0; x < VIEW_W; x += 28) {
    ctx.fillRect(x, GROUND_Y + 2, 14, 6)
  }

  // 底部左格：蓄力条 [12, 438, 244, 30]。
  roundRectPath(ctx, 12, 438, 244, 30, 6)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('蓄力', 20, 458)
  ctx.fillStyle = 'rgba(226,226,238,0.14)'
  roundRectPath(ctx, 56, 448, 128, 10, 4)
  ctx.fill()
  const fillRatio = aim.pulling ? aim.power : (aim.aimDeg - MIN_AIM) / (MAX_AIM - MIN_AIM)
  const barW = Math.max(0, Math.min(1, fillRatio)) * 128
  if (barW > 0) {
    ctx.fillStyle = aim.pulling ? THEME.gold : accent(5)
    roundRectPath(ctx, 56, 448, barW, 10, 4)
    ctx.fill()
  }
  ctx.textAlign = 'right'
  ctx.fillStyle = aim.pulling ? THEME.gold : THEME.text
  ctx.fillText(Math.round(aim.aimDeg) + '°', 248, 458)

  // 底部中格：邻房保护状态 [272, 438, 174, 30]。
  roundRectPath(ctx, 272, 438, 174, 30, 6)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('邻房', 280, 458)
  const houseLabel =
    state.houseHits === 0
      ? '完好'
      : state.houseHits >= HOUSE_HITS_MAX
        ? '已损'
        : '警示 ' + state.houseHits + '/' + HOUSE_HITS_MAX
  const houseColor = state.houseHits === 0 ? THEME.good : state.houseHits === 1 ? THEME.gold : THEME.bad
  ctx.textAlign = 'right'
  ctx.fillStyle = houseColor
  ctx.fillText(houseLabel, 438, 458)

  // 底部右格：当前操作提示 [462, 438, 166, 30]。
  roundRectPath(ctx, 462, 438, 166, 30, 6)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  const statusText =
    state.ball.phase === 'swinging'
      ? '摆锤撞击中'
      : aim.pulling
        ? '松手出球'
        : '拖拉或按空格'
  ctx.textAlign = 'center'
  ctx.fillStyle = aim.pulling ? THEME.gold : THEME.textMuted
  ctx.fillText(statusText, 545, 458)
}

/**
 * 渲染拆楼摆球一帧。
 * 按状态显式分支：playing / paused / over / win / help（帮助面板始终画在最末尾）。
 * @param ctx - 2D 渲染上下文。
 * @param state - 游戏纯数据状态。
 * @param aim - 当前瞄准蓄力预览。
 * @param t - 动画时钟毫秒（用于闪烁提示）。
 * @param particles - 可选粒子池（在遮罩与帮助面板之前绘制）。
 * @param dtMs - 粒子推进毫秒数。
 */
export function renderWrecking(
  ctx: CanvasRenderingContext2D,
  state: WreckingState,
  aim: AimPreview,
  t: number,
  particles?: ParticleSystem,
  dtMs = 0,
): void {
  drawBackground(ctx, VIEW_W, VIEW_H)

  // 场景主体：吊车、引导弧、楼体方块、碎屑、受保护邻房、摆锤。
  drawCrane(ctx)
  const showPull = state.phase === 'playing' && !state.paused && state.ball.phase === 'rest' && aim.pulling
  drawArcGuide(ctx, aim, showPull)

  for (const b of state.blocks) {
    if (b.state !== 'gone') drawBlock(ctx, b)
  }

  // 飞溅碎块。
  for (const d of state.debris) {
    if (!d.active) continue
    ctx.fillStyle = THEME.gold
    ctx.globalAlpha = Math.min(1, d.life)
    ctx.fillRect(d.x - d.size / 2, d.y - d.size / 2, d.size, d.size)
  }
  ctx.globalAlpha = 1

  drawHouse(ctx, state, t)

  // 摆锤位置：静止拉球时按预瞄角显示，其余按真实物理位置显示。
  if (showPull) {
    const preview = ballPos((-aim.aimDeg * Math.PI) / 180)
    drawBall(ctx, preview.x, preview.y, true)
  } else {
    drawBall(ctx, state.ball.x, state.ball.y, state.ball.phase === 'swinging')
  }

  // 地面与底部状态条。
  drawGroundAndFooter(ctx, state, aim)
  if (particles !== undefined) particles.tick(ctx, dtMs)

  // 顶部 HUD 4 卡（均在 y=8..34，与右上 60x24 说明按钮互不重叠）。
  const def = levelDef(state.level)
  const pct = Math.round(demolishedRatio(state) * 100)
  const targetPct = Math.round(def.target * 100)
  drawHudCard(ctx, 12, 106, '关卡', (state.level + 1) + '/' + LEVEL_COUNT)
  drawHudCard(
    ctx,
    132,
    114,
    '摆次',
    String(state.swingsLeft),
    state.swingsLeft <= 1 ? THEME.bad : THEME.text,
  )
  drawHudCard(
    ctx,
    260,
    158,
    '拆除',
    pct + '%/' + targetPct + '%',
    pct >= targetPct ? THEME.good : THEME.text,
  )
  drawHudCard(ctx, 432, 124, '得分', String(state.score), THEME.gold)

  // 显式分态渲染：playing / paused / over / win。
  if (state.paused) {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续 · H 说明')
  } else if (state.phase === 'over') {
    const reason = state.reason === null ? '未能过关' : (REASON_TEXT[state.reason] ?? '未能过关')
    drawOverlay(ctx, VIEW_W, VIEW_H, '拆楼失败', reason + ' · 点击或按 R 重来', THEME.bad)
  } else if (state.phase === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '全部拆除', '最终得分 ' + state.score + ' · 点击或按 R 重玩', THEME.gold)
  } else if (state.phase === 'playing') {
    // 进行中横幅（短暂提示本关拆除目标）。
    if (state.bannerTimer > 0) {
      ctx.globalAlpha = Math.min(1, state.bannerTimer)
      ctx.font = 'bold 20px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = THEME.gold
      ctx.fillText(spaced(state.banner), VIEW_W / 2, 118)
      ctx.globalAlpha = 1
    }
  }

  // 右上角 60x24 说明按钮（在遮罩之后绘制，任何状态都可点击）。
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

  // 帮助面板（help 态）：永远画在渲染函数最末尾（最上层），任何阶段可开合。
  if (state.helpOpen) {
    ctx.fillStyle = 'rgba(13,13,20,0.62)'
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
    ctx.fillText('拆楼摆球 · 玩法说明', VIEW_W / 2, HELP_PANEL.y + 34)
    ctx.font = '500 15px system-ui, sans-serif'
    ctx.fillStyle = THEME.textMuted
    for (let i = 0; i < HELP_LINES.length; i += 1) {
      ctx.fillText(HELP_LINES[i]!, VIEW_W / 2, HELP_PANEL.y + 68 + i * 31)
    }
  }
}
