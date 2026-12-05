/**
 * 塔台指挥渲染层：纯 canvas 绘制，无 DOM。雷达环与扫掠线、底部跑道（左进
 * 右出）、按高度层配色的飞机（选中高亮、同层告警闪烁、低油量红字）、
 * HUD、关卡横幅、暂停/失败/通关遮罩；说明按钮与帮助面板画在遮罩之后，
 * 帮助面板永远在渲染函数最末尾（最上层），任何阶段可开合。
 */
import {
  THEME, accent, drawBackground, drawOverlay, glow, noGlow, roundRectPath, spaced,
} from '../theme.ts'
import {
  ENTRY_W, FAST_SPEED, FUEL_SECONDS, RX1, RX2, RY, RUNWAY_H, RUNWAY_TOP,
  VIEW_W, WARN_R, levelTarget, type AtcPlane, type AtcState,
} from './engine.ts'

/** 说明按钮矩形（index 层点击命中测试用）。 */
export const HELP_RECT = { x: 408, y: 8, w: 60, h: 24 }

/** 帮助面板行文案（15px、7 行）。 */
const HELP_LINES = [
  '点击或 Tab 选中飞机；←/→ 每次转向 15°',
  '↑/↓ 升降高度层（0-5）；S 切换快/慢速',
  '对准跑道方向 ±15°、层 0、慢速，进入入口区即落地',
  '同层两机过近先警告闪烁，重叠即坠机',
  '燃油有限；完全进入雷达后再出界判失败',
  '每关降落目标数递增，共 5 关',
  'R 重开 · P 暂停 · H 或点「说明」开合本面板',
]

/** 失败原因文案。 */
const REASON_TEXT: Record<string, string> = {
  crash: '两机相撞',
  fuel: '燃油耗尽',
  exit: '飞出雷达区',
}

/** 画一架飞机：机身三角、呼号、高度层数字、选中呼吸环。 */
function drawPlane(ctx: CanvasRenderingContext2D, p: AtcPlane, state: AtcState, t: number): void {
  const color = accent(p.alt)
  const rad = (p.heading * Math.PI) / 180
  ctx.save()
  ctx.translate(p.x, p.y)
  ctx.rotate(rad)
  glow(ctx, color, 8)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(9, 0)
  ctx.lineTo(-7, -6)
  ctx.lineTo(-4, 0)
  ctx.lineTo(-7, 6)
  ctx.closePath()
  ctx.fill()
  noGlow(ctx)
  ctx.restore()
  ctx.font = '600 11px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = p.fuel < 25 ? THEME.bad : color
  ctx.fillText('A' + p.id, p.x + 10, p.y - 8)
  ctx.fillStyle = THEME.textMuted
  ctx.fillText(String(p.alt), p.x - 20, p.y - 8)
  if (state.selected === p.id) {
    const pulse = 14 + Math.sin(t / 260) * 2
    ctx.strokeStyle = color
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(p.x, p.y, pulse, 0, Math.PI * 2)
    ctx.stroke()
  }
}

/** 左上 HUD 一行：标签定锚 x=12，数值右锚 x=118（数字变化不挪布局）。 */
function hudRow(ctx: CanvasRenderingContext2D, y: number, label: string, value: string): void {
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText(label, 12, y)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.text
  ctx.fillText(value, 118, y)
}

/**
 * 渲染一帧。
 * @param ctx - 画布上下文。
 * @param state - 游戏状态（读 helpOpen/paused/phase 分支画面）。
 * @param w - 逻辑宽。
 * @param h - 逻辑高。
 * @param t - 动画时钟毫秒（闪烁/呼吸相位）。
 */
export function renderAtc(ctx: CanvasRenderingContext2D, state: AtcState, w: number, h: number, t: number): void {
  drawBackground(ctx, w, h)

  // 雷达环与扫掠线（装饰）。
  const cx = VIEW_W / 2
  const cy = 300
  ctx.strokeStyle = 'rgba(122,162,247,0.10)'
  ctx.lineWidth = 1
  for (const r of [80, 160, 240]) {
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  const sweep = (t / 2600) % (Math.PI * 2)
  ctx.strokeStyle = 'rgba(122,162,247,0.16)'
  ctx.beginPath()
  ctx.moveTo(cx, cy)
  ctx.lineTo(cx + Math.cos(sweep) * 240, cy + Math.sin(sweep) * 240)
  ctx.stroke()

  // 跑道（底部水平，左进右出）。
  ctx.fillStyle = '#262636'
  roundRectPath(ctx, RX1, RUNWAY_TOP, RX2 - RX1, RUNWAY_H, 4)
  ctx.fill()
  ctx.strokeStyle = 'rgba(226,226,238,0.30)'
  ctx.setLineDash([10, 8])
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(RX1 + 10, RY)
  ctx.lineTo(RX2 - 10, RY)
  ctx.stroke()
  ctx.setLineDash([])
  // 入口区高亮（左端）。
  ctx.fillStyle = 'rgba(158,206,106,0.10)'
  ctx.fillRect(RX1, RUNWAY_TOP, ENTRY_W, RUNWAY_H)
  ctx.strokeStyle = 'rgba(158,206,106,0.35)'
  ctx.lineWidth = 1
  ctx.setLineDash([4, 4])
  ctx.strokeRect(RX1, RUNWAY_TOP, ENTRY_W, RUNWAY_H)
  ctx.setLineDash([])
  // 跑道端数字。
  ctx.font = '600 10px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('RWY 12 →', (RX1 + RX2) / 2, RY + 4)

  // 飞机。
  for (const p of state.planes) drawPlane(ctx, p, state, t)

  // 同层告警闪烁（红圈，220ms 相位）。
  if (Math.floor(t / 220) % 2 === 0) {
    const warned = new Set<number>()
    for (const w of state.warnings) {
      warned.add(w.a)
      warned.add(w.b)
    }
    ctx.strokeStyle = THEME.bad
    ctx.lineWidth = 2
    for (const p of state.planes) {
      if (!warned.has(p.id)) continue
      ctx.beginPath()
      ctx.arc(p.x, p.y, WARN_R, 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  // 关卡/落地横幅（画在帮助面板之下、遮罩之下）。横幅基线 y=120。
  if (state.bannerTimer > 0) {
    ctx.globalAlpha = Math.min(1, state.bannerTimer)
    ctx.font = 'bold 22px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.gold
    ctx.fillText(spaced(state.banner), VIEW_W / 2, 120)
    ctx.globalAlpha = 1
  }

  // HUD：左上两行（数值右锚 x=118）。基线 y=20 / y=38。
  hudRow(ctx, 20, '关卡', String(state.level + 1))
  hudRow(ctx, 38, '降落', state.landed + '/' + levelTarget(state.level))

  // 底部左：选中机信息（定宽槽位，基线 y=560）。槽位 x：12/48/84/120，油量条 156-226。
  const sel = state.planes.find((p) => p.id === state.selected)
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  if (sel === undefined) {
    ctx.fillStyle = THEME.textMuted
    ctx.fillText('未选机', 12, 560)
  } else {
    ctx.fillStyle = THEME.textMuted
    ctx.fillText('机', 12, 560)
    ctx.fillStyle = accent(sel.alt)
    ctx.fillText('A' + sel.id, 48, 560)
    ctx.fillStyle = THEME.text
    ctx.fillText('层' + sel.alt, 84, 560)
    ctx.fillText(sel.speed === FAST_SPEED ? '快' : '慢', 120, 560)
    ctx.fillStyle = 'rgba(226,226,238,0.18)'
    ctx.fillRect(156, 552, 70, 8)
    ctx.fillStyle = sel.fuel < 25 ? THEME.bad : THEME.good
    ctx.fillRect(156, 552, (70 * Math.max(0, sel.fuel)) / FUEL_SECONDS, 8)
  }

  // 底部右：得分（标签左锚 x=400，数值右锚 x=468，数字变化不挪布局）。基线 y=560。
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('得分', 400, 560)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.text
  ctx.fillText(String(state.score), 468, 560)

  // 遮罩：按 phase/paused 显式分支，每态都有画面。
  if (state.paused) {
    drawOverlay(ctx, w, h, '已暂停', '按 P 继续 · H 说明')
  } else if (state.phase === 'over') {
    const reason = state.reason === null ? '' : REASON_TEXT[state.reason]
    drawOverlay(ctx, w, h, '任务失败', reason + ' · R 重来', THEME.bad)
  } else if (state.phase === 'win') {
    drawOverlay(ctx, w, h, '全部通关', '最终得分 ' + state.score, THEME.gold)
  }

  // 说明按钮（遮罩之后仍可见可点）。60x24，右上角。
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = state.helpOpen ? THEME.panelEdge : THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText('说明', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + 16)

  // 帮助面板：永远画在最末尾（最上层），任何阶段可开合。
  if (state.helpOpen) {
    ctx.fillStyle = 'rgba(13,13,20,0.55)'
    ctx.fillRect(0, 0, w, h)
    roundRectPath(ctx, 60, 150, 360, 250, 10)
    ctx.fillStyle = THEME.panel
    ctx.fill()
    ctx.strokeStyle = THEME.panelEdge
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.font = 'bold 16px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.text
    ctx.fillText('塔台指挥 · 说明', VIEW_W / 2, 184)
    ctx.font = '500 15px system-ui, sans-serif'
    ctx.fillStyle = THEME.textMuted
    for (let i = 0; i < HELP_LINES.length; i += 1) {
      ctx.fillText(HELP_LINES[i]!, VIEW_W / 2, 214 + i * 26)
    }
  }
}
