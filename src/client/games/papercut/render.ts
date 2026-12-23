/**
 * 剪纸(papercut)纯 Canvas 渲染层:左侧是对折后的半张红纸,虚线图案为待剪轮廓,已剪的部分
 * 变成白色缺口;右侧实时镜像出展开后的完整窗花(对称轴在中间);剪刀跟随鼠标,剪偏时闪红。
 * 顶部 HUD(关卡 / 进度 / 剪偏 / 右锚得分)与右上角 60x24「说明」按钮。渲染末尾按显式
 * 阶段分支绘制遮罩,最后在最顶层绘制帮助面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  FOLD_X,
  LEVEL_COUNT,
  MAX_MISSES,
  PAPER,
  VIEW_H,
  VIEW_W,
  gradeFor,
  readPhase,
  type CutState,
  type Phase,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
export const STATUS_RECT = { x: 16, y: 350, w: 608, h: 40 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const
/** 右侧展开窗花的缩放与位置。 */
const MIRROR_CX = FOLD_X
const MIRROR_SCALE = 0.55
const MIRROR_X = 460

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface CutView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
}

const HELP_LINES: readonly string[] = [
  '剪纸 · 规则与技巧',
  '1. 目标:沿虚线剪完半边图案,展开成一朵对称窗花,共 5 关。',
  '2. 按住左键/空格开始剪,移动鼠标沿虚线走;右侧实时显示展开后的样子。',
  '3. 剪偏(离线太远)会掉一块红纸——每关最多 5 次,超过失败;0 次剪偏有完美奖励。',
  '4. 停 0.7 秒剪刀会合上,需从断点重新按住;松手也会停。',
  '5. 越往后图案越复杂、容差越窄——手要稳,匀速走。',
  '6. 按住左键/空格剪 · P 暂停 · R 重开 · H 说明',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: CutState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '进度', state.idx + '/' + state.path.length, 'left', THEME.good)
  hudPair(ctx, 270, y, '剪偏', state.misses + '/' + MAX_MISSES, 'left', state.misses === 0 ? THEME.gold : state.misses >= 3 ? THEME.bad : THEME.text)
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

/** 画半边图案的填充轮廓(用于窗花):从折线出发沿路径绕回。 */
function traceHalf(ctx: CanvasRenderingContext2D, path: { x: number, y: number }[], upTo: number, mirror: number, scale: number, ox: number): void {
  if (upTo < 2) return
  const tx = (p: { x: number, y: number }): number => ox + (MIRROR_CX - p.x) * scale * mirror
  const ty = (p: { x: number, y: number }): number => PAPER.y + (p.y - PAPER.y) * scale + 20
  ctx.beginPath()
  ctx.moveTo(tx(path[0]!), ty(path[0]!))
  for (let i = 1; i < upTo; i += 1) ctx.lineTo(tx(path[i]!), ty(path[i]!))
}

/** 窗花:红纸上挖掉路径外部的区域。画法:先画红纸,再用路径 + 折线围成的「保留区」外反色。 */
function drawWindow(ctx: CanvasRenderingContext2D, state: CutState): void {
  const w = PAPER.w * MIRROR_SCALE
  const h = PAPER.h * MIRROR_SCALE
  const x0 = MIRROR_X
  const y0 = PAPER.y + 20
  // 底纸(白)。
  ctx.fillStyle = '#f0e8e0'
  ctx.fillRect(x0 - w - 10, y0 - 10, w * 2 + 20, h + 20)
  ctx.strokeStyle = '#8a8a9a'
  ctx.strokeRect(x0 - w - 10, y0 - 10, w * 2 + 20, h + 20)
  // 红纸两半。
  for (const mirror of [-1, 1]) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(x0 + (mirror === -1 ? -w : 0), y0, w, h)
    ctx.clip()
    ctx.fillStyle = '#c8283c'
    ctx.fillRect(x0 - w, y0, w * 2, h)
    // 已剪区域:路径与折线之间以外的部分变白(挖掉)。
    if (state.idx >= 2) {
      ctx.fillStyle = '#f0e8e0'
      traceHalf(ctx, state.path, state.idx, mirror, MIRROR_SCALE, x0)
      // 沿折线闭合:终点 → 折线底 → 折线顶 → 起点。
      const last = state.path[state.idx - 1]!
      const tx = (px: number): number => x0 + (MIRROR_CX - px) * MIRROR_SCALE * mirror
      const ty = (py: number): number => PAPER.y + (py - PAPER.y) * MIRROR_SCALE + 20
      ctx.lineTo(tx(FOLD_X), ty(last.y))
      ctx.lineTo(tx(FOLD_X), ty(state.path[0]!.y))
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
  }
  // 折线。
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'
  ctx.setLineDash([4, 4])
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x0, y0 + h)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('展开预览', x0, y0 - 18)
}

/** 左侧对折红纸 + 虚线 + 已剪缺口 + 剪刀。 */
function drawPaper(ctx: CanvasRenderingContext2D, state: CutState, mx: number | null, my: number | null): void {
  // 红纸。
  ctx.fillStyle = '#c8283c'
  ctx.fillRect(PAPER.x, PAPER.y, PAPER.w, PAPER.h)
  ctx.strokeStyle = '#8a1a2a'
  ctx.lineWidth = 2
  ctx.strokeRect(PAPER.x, PAPER.y, PAPER.w, PAPER.h)
  ctx.lineWidth = 1
  // 折线(右侧)。
  ctx.strokeStyle = 'rgba(255,255,255,0.7)'
  ctx.setLineDash([6, 4])
  ctx.beginPath()
  ctx.moveTo(FOLD_X, PAPER.y)
  ctx.lineTo(FOLD_X, PAPER.y + PAPER.h)
  ctx.stroke()
  ctx.setLineDash([])
  // 已剪缺口:路径到折线之间的区域变白。
  if (state.idx >= 2) {
    ctx.fillStyle = '#f0e8e0'
    traceHalf(ctx, state.path, state.idx, 1, 1, FOLD_X)
    const last = state.path[state.idx - 1]!
    ctx.lineTo(FOLD_X, last.y)
    ctx.lineTo(FOLD_X, state.path[0]!.y)
    ctx.closePath()
    ctx.fill()
  }
  // 虚线(未剪部分)。
  ctx.setLineDash([4, 4])
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(state.path[state.idx]!.x, state.path[state.idx]!.y)
  for (let i = state.idx; i < state.path.length; i += 1) ctx.lineTo(state.path[i]!.x, state.path[i]!.y)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.lineWidth = 1
  // 已剪部分描白实线。
  if (state.idx >= 2) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'
    ctx.beginPath()
    ctx.moveTo(state.path[0]!.x, state.path[0]!.y)
    for (let i = 1; i < state.idx; i += 1) ctx.lineTo(state.path[i]!.x, state.path[i]!.y)
    ctx.stroke()
  }
  // 起点。
  ctx.fillStyle = THEME.gold
  ctx.beginPath()
  ctx.arc(state.path[0]!.x, state.path[0]!.y, 5, 0, Math.PI * 2)
  ctx.fill()
  // 当前待剪点脉冲。
  const t = state.path[state.idx]!
  const pulse = 0.3 + Math.sin(state.time * 8) * 0.2
  ctx.fillStyle = 'rgba(224,175,104,' + pulse.toFixed(2) + ')'
  ctx.beginPath()
  ctx.arc(t.x, t.y, 10, 0, Math.PI * 2)
  ctx.fill()
  // 剪刀。
  const sx = mx ?? state.cx
  const sy = my ?? state.cy
  const near = Math.hypot(sx - t.x, sy - t.y) <= (18 - 2.5 * state.level) * 1.5
  ctx.strokeStyle = state.cutting ? (near ? THEME.gold : THEME.bad) : near ? '#ffe0a0' : '#a0a0b0'
  ctx.lineWidth = 2.5
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(sx - 12, sy - 12)
  ctx.lineTo(sx + 4, sy + 4)
  ctx.moveTo(sx + 12, sy - 12)
  ctx.lineTo(sx - 4, sy + 4)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.lineCap = 'butt'
  if (state.justMiss > 0) {
    ctx.strokeStyle = 'rgba(247,118,142,' + (state.justMiss * 2.5).toFixed(2) + ')'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(sx, sy, 18, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 1
  }
}

function drawStatus(ctx: CanvasRenderingContext2D, state: CutState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 25
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('偏') >= 0 || state.notice.indexOf('坏') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.gold) : THEME.textMuted
  const tip = state.cutting ? '沿着虚线走…' : state.idx === 0 ? '从金点处按住开始剪' : '从断点按住续上'
  ctx.fillText(state.noticeTimer > 0 ? state.notice : tip, STATUS_RECT.x + 14, y, 400)
  ctx.fillStyle = state.misses === 0 ? THEME.gold : THEME.textMuted
  ctx.fillText(state.misses === 0 ? '完美进行中' : gradeFor(state.misses) === 'good' ? '还不错' : '有点毛边', STATUS_RECT.x + 430, y, 120)
  hudPair(ctx, STATUS_RECT.x + STATUS_RECT.w - 14, y, '时间', String(Math.max(0, Math.ceil(state.limit - state.time))) + 's', 'right', state.limit - state.time < 10 ? THEME.bad : THEME.text)
}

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
  for (let i = 1; i < HELP_LINES.length; i += 1) {
    ctx.fillStyle = THEME.text
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 24, HELP_PANEL.y + 36 + i * 30, HELP_PANEL.w - 48)
  }
}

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

export function helpButtonHit(x: number, y: number): boolean {
  return x >= HELP_RECT.x && x <= HELP_RECT.x + HELP_RECT.w && y >= HELP_RECT.y && y <= HELP_RECT.y + HELP_RECT.h
}

export function resolveRenderPhase(state: CutState, view: CutView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染剪纸完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 * @param mouseX - 鼠标逻辑 x(可为 null)。
 * @param mouseY - 鼠标逻辑 y(可为 null)。
 */
export function renderCut(ctx: CanvasRenderingContext2D, state: CutState, view: CutView, mouseX: number | null, mouseY: number | null): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawPaper(ctx, state, mouseX, mouseY)
  drawWindow(ctx, state)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '窗花满窗 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, state.misses >= MAX_MISSES ? '剪坏了太多' : '时间到了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
