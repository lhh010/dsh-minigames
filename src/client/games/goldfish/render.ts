/**
 * 捞金鱼(goldfish)纯 Canvas 渲染层:俯视浅水槽风格。顶部 HUD(关卡、
 * 已捞、耐久、右锚时间、右锚生命)与右上角 60x24「说明」按钮;中部水槽
 * (柔和涟漪、橙/金色椭圆金鱼与尾鳍摆动、虚线纸网圈与耐久环、破网红闪、
 * 捞起飘字);底部提示栏。渲染末尾按显式状态分支绘制各阶段遮罩
 * (playing / paused / over / won / help),最后在最顶层绘制帮助面板
 * (15-16px,8 行)与「说明」按钮。本模块纯绘制,不修改游戏逻辑状态,
 * 不含反引号模板字符串,也不向控制台输出。
 */
import {
  THEME,
  accent,
  drawBackground,
  drawOverlay,
  glow,
  hudPair,
  noGlow,
  roundRectPath,
  type ParticleSystem,
} from '../theme.ts'
import { FISH_STATS, HUD_H, LEVEL_COUNT, SCOOP_R, TANK, VIEW_H, VIEW_W, type Fish, type GoldfishState } from './engine.ts'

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

/** 顶部 HUD 面板矩形(16..552 x 8..32)。 */
export const HUD_RECT: Rect = { x: 16, y: 8, w: 536, h: 24 }
/** 右上角 60x24 说明按钮矩形(564..624 x 8..32,与 HUD 间距 12px)。 */
export const HELP_RECT: Rect = { x: 564, y: 8, w: 60, h: 24 }
/** 底部提示栏矩形(16..624 x 360..392,与水槽底边 356 间距 4px)。 */
export const FOOTER_RECT: Rect = { x: 16, y: 360, w: 608, h: 32 }
/** 帮助覆盖卡片矩形(仅 helpOpen 时绘于最顶层,80..560 x 70..330)。 */
export const HELP_PANEL: Rect = { x: 80, y: 70, w: 480, h: 260 }

/** 渲染层使用的显式阶段枚举(含暂停态与帮助态)。 */
export type RenderPhase = 'playing' | 'paused' | 'over' | 'won' | 'help'

/** 一次捞起/破网的飘字。 */
export interface Popup {
  /** 文字。 */
  text: string
  /** 逻辑 x。 */
  x: number
  /** 逻辑 y。 */
  y: number
  /** 剩余显示毫秒数。 */
  ms: number
  /** 文字颜色。 */
  color: string
}

/** 渲染所需的视图状态(由 index.ts 维护)。 */
export interface GoldfishView {
  /** 是否暂停。 */
  paused: boolean
  /** 帮助面板是否展开。 */
  helpOpen: boolean
  /** 粒子池(水花与捞起特效)。 */
  particles: ParticleSystem
  /** 破网红闪剩余毫秒数(0 表示无)。 */
  flashMs: number
  /** 破网位置 x。 */
  flashX: number
  /** 破网位置 y。 */
  flashY: number
  /** 飘字列表。 */
  popups: Popup[]
  /** 距上一帧毫秒数(驱动粒子)。 */
  dtMs: number
  /** 累计渲染毫秒数(驱动涟漪与尾鳍)。 */
  clockMs: number
}

/** 帮助面板完整文案(共 8 行:1 行 16px 标题 + 7 行 15px 规则)。 */
const HELP_LINES: readonly string[] = [
  '捞金鱼 · 规则与技巧',
  '1. 目标:倒计时结束前捞够本关配额,共 5 关,配额逐关增加。',
  '2. 压网:按住左键把纸网压入水中,此时网移动变慢、耐久持续流失。',
  '3. 捞鱼:鱼完全进入虚线网圈后松开左键即捞起,大鱼分高但更撕网。',
  '4. 逃离:鱼会躲开网影,网入水后逃得更快,离水时预判位置再压网。',
  '5. 耐久:快速拖动入水的纸网损耗更快;耐久归零即破网并失去 1 条命。',
  '6. 黄金鱼分值最高;过关按剩余时间加分并回复 1 点生命。',
  '7. 按键:P 暂停 · R 重开 · H 或点右上「说明」开关本页。',
]

/** 鱼型体色。 */
const FISH_BODY: Readonly<Record<Fish['kind'], string>> = {
  small: '#f7764a',
  mid: '#ff9e64',
  big: '#e06a3a',
  golden: '#e0af68',
}
/** 鱼型尾鳍色。 */
const FISH_TAIL: Readonly<Record<Fish['kind'], string>> = {
  small: '#d95a33',
  mid: '#e07f45',
  big: '#b84f2a',
  golden: '#c8923f',
}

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
 * 命中测试:右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中说明按钮。
 */
export function helpButtonHit(x: number, y: number): boolean {
  return inside(HELP_RECT, x, y)
}

/**
 * 根据逻辑状态与视图标志解析显式渲染阶段。
 * @param state - 对局状态。
 * @param view - 视图状态。
 * @returns 当前渲染阶段。
 */
export function resolveRenderPhase(state: GoldfishState, view: GoldfishView): RenderPhase {
  if (view.helpOpen) return 'help'
  if (view.paused) return 'paused'
  if (state.phase === 'over') return 'over'
  if (state.phase === 'won') return 'won'
  return 'playing'
}

/** 将秒数格式化为等宽分秒文本(如 00:50)。 */
function formatTime(sec: number): string {
  const whole = Math.max(0, Math.ceil(sec))
  const m = Math.floor(whole / 60)
  const s = whole % 60
  const mm = m < 10 ? '0' + m : String(m)
  const ss = s < 10 ? '0' + s : String(s)
  return mm + ':' + ss
}

/** 绘制通用圆角底板。 */
function drawCard(ctx: CanvasRenderingContext2D, rect: Rect, r = 8): void {
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, r)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
}

/** 顶部 HUD:左三项 + 右锚时间与生命(同水平带净距均 >= 60px)。 */
function drawHud(ctx: CanvasRenderingContext2D, state: GoldfishState): void {
  drawCard(ctx, HUD_RECT, 7)
  const y = 24
  hudPair(ctx, 28, y, '关卡', state.level + '/' + LEVEL_COUNT, 'left', THEME.text)
  hudPair(ctx, 130, y, '已捞', state.caught + '/' + state.quota, 'left', accent(5))
  const s = state.scoop
  const durRatio = s.dur / Math.max(1, s.maxDur)
  const durColor = durRatio <= 0.25 ? THEME.bad : (durRatio <= 0.5 ? THEME.gold : THEME.text)
  hudPair(ctx, 240, y, '耐久', Math.ceil(s.dur) + '/' + s.maxDur, 'left', durColor)
  const timeColor = state.time <= 10 ? THEME.bad : (state.time <= 20 ? THEME.gold : THEME.text)
  hudPair(ctx, 436, y, '时间', formatTime(state.time), 'right', timeColor)
  hudPair(ctx, 540, y, '生命', String(Math.max(0, state.lives)), 'right', state.lives <= 1 ? THEME.bad : THEME.text)
}

/** 绘制水槽:池壁、水体渐变与柔和漂移涟漪。 */
function drawTank(ctx: CanvasRenderingContext2D, view: GoldfishView): void {
  roundRectPath(ctx, TANK.x - 4, TANK.y - 4, TANK.w + 8, TANK.h + 8, 12)
  ctx.fillStyle = '#2a2438'
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
  const water = ctx.createLinearGradient(0, TANK.y, 0, TANK.y + TANK.h)
  water.addColorStop(0, '#1d3b5c')
  water.addColorStop(1, '#152b47')
  roundRectPath(ctx, TANK.x, TANK.y, TANK.w, TANK.h, 9)
  ctx.fillStyle = water
  ctx.fill()
  // 柔和涟漪:几条随时间漂移的淡色椭圆弧线。
  ctx.save()
  roundRectPath(ctx, TANK.x, TANK.y, TANK.w, TANK.h, 9)
  ctx.clip()
  ctx.strokeStyle = 'rgba(125,207,255,0.10)'
  ctx.lineWidth = 1.5
  for (let i = 0; i < 7; i += 1) {
    const t = view.clockMs * 0.001
    const rx = 60 + i * 31
    const cx = TANK.x + 70 + ((i * 97) % (TANK.w - 140)) + Math.sin(t * 0.6 + i) * 14
    const cy = TANK.y + 50 + ((i * 71) % (TANK.h - 100)) + Math.cos(t * 0.5 + i * 1.3) * 10
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.1 + i * 0.9)
    ctx.globalAlpha = 0.35 + pulse * 0.65
    ctx.beginPath()
    ctx.ellipse(cx, cy, rx + pulse * 6, (rx + pulse * 6) * 0.38, 0, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  ctx.restore()
}

/** 绘制一条金鱼:按朝向旋转的椭圆身体、摆动尾鳍与眼睛。 */
function drawFish(ctx: CanvasRenderingContext2D, fish: Fish): void {
  const body = FISH_BODY[fish.kind]
  const tail = FISH_TAIL[fish.kind]
  const r = fish.radius
  const wag = Math.sin(fish.wag) * 0.55
  ctx.save()
  ctx.translate(fish.x, fish.y)
  ctx.rotate(fish.heading)
  // 尾鳍:身体后方三角,绕尾根摆动。
  ctx.fillStyle = tail
  ctx.beginPath()
  ctx.moveTo(-r * 0.9, 0)
  ctx.lineTo(-r * 1.9, -r * 0.7 + wag * r * 0.6)
  ctx.lineTo(-r * 1.9, r * 0.7 + wag * r * 0.6)
  ctx.closePath()
  ctx.fill()
  // 身体:沿朝向拉长的椭圆,黄金鱼带柔光。
  if (fish.kind === 'golden') glow(ctx, THEME.gold, 10)
  ctx.fillStyle = body
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 1.25, r * 0.85, 0, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)
  // 背部高光。
  ctx.fillStyle = 'rgba(255,255,255,0.22)'
  ctx.beginPath()
  ctx.ellipse(r * 0.1, -r * 0.3, r * 0.6, r * 0.22, 0, 0, Math.PI * 2)
  ctx.fill()
  // 眼睛。
  ctx.fillStyle = '#1a1420'
  ctx.beginPath()
  ctx.arc(r * 0.7, -r * 0.28, Math.max(1.2, r * 0.16), 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** 绘制纸网:入水时淡红填充与网影、虚线网圈、外圈耐久环。 */
function drawScoop(ctx: CanvasRenderingContext2D, state: GoldfishState, view: GoldfishView): void {
  const s = state.scoop
  const ratio = Math.max(0, Math.min(1, s.dur / Math.max(1, s.maxDur)))
  if (s.lowered) {
    // 网影:鱼据此逃离,入水后更深。
    ctx.fillStyle = 'rgba(247,118,142,0.14)'
    ctx.beginPath()
    ctx.arc(s.x, s.y, SCOOP_R, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.setLineDash([6, 5])
  ctx.lineDashOffset = -view.clockMs * 0.02
  ctx.strokeStyle = s.lowered ? 'rgba(247,118,142,0.95)' : 'rgba(226,226,238,0.85)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(s.x, s.y, SCOOP_R, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  // 纸网提手(朝右上的短线)。
  ctx.strokeStyle = s.lowered ? 'rgba(247,118,142,0.9)' : 'rgba(226,226,238,0.7)'
  ctx.beginPath()
  ctx.moveTo(s.x + SCOOP_R * 0.72, s.y - SCOOP_R * 0.72)
  ctx.lineTo(s.x + SCOOP_R + 16, s.y - SCOOP_R - 16)
  ctx.stroke()
  // 耐久环:从顶部顺时针,剩余比例决定弧长。
  ctx.lineWidth = 4
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'
  ctx.beginPath()
  ctx.arc(s.x, s.y, SCOOP_R + 8, 0, Math.PI * 2)
  ctx.stroke()
  const ringColor = ratio <= 0.25 ? THEME.bad : (ratio <= 0.5 ? THEME.gold : accent(5))
  ctx.strokeStyle = ringColor
  ctx.beginPath()
  ctx.arc(s.x, s.y, SCOOP_R + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio)
  ctx.stroke()
  ctx.lineWidth = 1
}

/** 绘制横幅(捞起/破网提示,淡出)。 */
function drawBanner(ctx: CanvasRenderingContext2D, state: GoldfishState): void {
  if (state.bannerT <= 0 || state.banner === '') return
  const alpha = Math.min(1, state.bannerT / 0.4)
  ctx.globalAlpha = alpha
  ctx.font = 'bold 18px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  glow(ctx, THEME.gold, 8)
  ctx.fillText(state.banner, TANK.x + TANK.w / 2, TANK.y + 34, 300)
  noGlow(ctx)
  ctx.globalAlpha = 1
}

/** 绘制捞起飘字(上浮淡出)。 */
function drawPopups(ctx: CanvasRenderingContext2D, view: GoldfishView): void {
  ctx.font = '700 14px system-ui, sans-serif'
  ctx.textAlign = 'center'
  for (const p of view.popups) {
    const t = 1 - p.ms / 900
    ctx.globalAlpha = Math.max(0, 1 - t)
    ctx.fillStyle = p.color
    ctx.fillText(p.text, p.x, p.y - t * 22, 160)
  }
  ctx.globalAlpha = 1
}

/** 绘制破网红闪:全屏红色暗角与网心扩散红环。 */
function drawTearFlash(ctx: CanvasRenderingContext2D, view: GoldfishView): void {
  if (view.flashMs <= 0) return
  const t = Math.min(1, view.flashMs / 600)
  ctx.fillStyle = 'rgba(247,118,142,' + (0.28 * t).toFixed(3) + ')'
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  ctx.strokeStyle = 'rgba(247,118,142,' + t.toFixed(3) + ')'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(view.flashX, view.flashY, SCOOP_R + (1 - t) * 70, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 1
}

/** 底部提示栏:左操作提示 + 右锚快捷键(净距 >= 200px)。 */
function drawFooter(ctx: CanvasRenderingContext2D, state: GoldfishState): void {
  drawCard(ctx, FOOTER_RECT, 8)
  const y = FOOTER_RECT.y + 21
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = state.scoop.lowered ? accent(5) : THEME.textMuted
  const left = state.scoop.lowered ? '纸网入水中:移动变慢 · 松开左键捞起入圈的鱼' : '移动鼠标追鱼 · 按住左键压网入水'
  ctx.fillText(left, FOOTER_RECT.x + 12, y, 300)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('P 暂停 · R 重开 · H 说明', FOOTER_RECT.x + FOOTER_RECT.w - 12, y)
}

/** 帮助覆盖面板(15-16px 大字,共 8 行;仅在 helpOpen 时绘于最顶层)。 */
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
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 20, HELP_PANEL.y + 60 + (i - 1) * 28, HELP_PANEL.w - 40)
  }
}

/** 右上角 60x24 说明按钮(永远绘于整帧最后,保证任何阶段可点)。 */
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
 * 渲染捞金鱼完整一帧。
 * 绘制顺序:背景 → HUD → 水槽 → 鱼群 → 纸网 → 飘字 → 横幅 → 粒子 →
 * 底部提示栏 → 破网红闪 → 按显式阶段分支(playing / paused / over /
 * won / help)绘制遮罩 → 最末尾绘制帮助面板(help 分支)与「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图与动画状态。
 */
export function renderGoldfish(ctx: CanvasRenderingContext2D, state: GoldfishState, view: GoldfishView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawTank(ctx, view)
  for (const fish of state.fish) drawFish(ctx, fish)
  if (state.phase === 'playing') drawScoop(ctx, state, view)
  drawPopups(ctx, view)
  drawBanner(ctx, state)
  view.particles.tick(ctx, view.dtMs)
  drawFooter(ctx, state)
  drawTearFlash(ctx, view)

  // 显式状态渲染分派:每个对局阶段独立分支。
  const phase = resolveRenderPhase(state, view)
  if (phase === 'playing') {
    // 捞鱼进行中:无遮罩,完整显示水槽与纸网。
  } else if (phase === 'help') {
    // 帮助展开:由末尾帮助面板覆盖,此处不画其他遮罩。
  } else if (phase === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续 · R 重开')
  } else if (phase === 'won') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H, '五关全部捞完',
      '总分 ' + state.score + ' · 剩余生命 ' + state.lives + ' · 点击或按 R 再来一轮',
      THEME.gold,
    )
  } else if (phase === 'over') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H, '游戏结束',
      (state.lives <= 0 ? '纸网耗尽' : '时间耗尽') + ' · 第 ' + state.level + ' 关 · 总分 ' + state.score + ' · 点击或按 R 重开',
      THEME.bad,
    )
  }

  // 最末尾层:帮助面板(help 分支)与 60x24 说明按钮,永远位于最上层。
  if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
