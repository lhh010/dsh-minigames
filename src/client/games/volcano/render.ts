/**
 * 火山大逃亡（volcano）画布渲染：纯函数，仅读 state 不修改。
 * 渲染顺序：背景（火山/地面/岩檐/安全区）→ 危险物 → 玩家 → HUD →
 * 遮罩（按 status 分支：playing / 暂停 / 失败 / 通关）→ 说明按钮 →
 * 帮助面板（渲染函数最末尾、任何阶段最上层、随时可开合）。
 */
import type { VolcanoState } from './engine.ts'
import { GROUND_Y, LEVELS, PLAYER_H, PLAYER_W, PLAYER_X, ROCK_SIZE, VIEW_H, VIEW_W } from './engine.ts'
import { THEME, accent, createParticles, drawOverlay, glow, hudPair, noGlow, roundRectPath } from '../theme.ts'

/** 渲染选项：帮助面板开合与暂停（由 index 层维护）。 */
export interface RenderOptions {
  helpOpen: boolean
  paused: boolean
}

/** 说明按钮矩形（60x24，右下角；index 层用同一常量做点击命中）。 */
export const HELP_RECT = { x: VIEW_W - 74, y: VIEW_H - 30, w: 60, h: 24 } as const

// 模块级粒子池与帧时钟（每个画布同一实例，与 dino 渲染同模式）。
const particles = createParticles()
let prevHp = 3
let prevNow = 0

/** 帮助面板行文案（15px、8 行）。 */
const HELP_LINES = [
  '火山喷发了！你自动向右奔跑，抵达右端绿色安全区即过关。',
  '空格 / ↑ / 点击画面：跳跃；按住不放跳得更高，点按是小跳。',
  '地面发红的岩浆裂缝必须跳过，踩中会掉血。',
  '身后滚来的熔岩弹分高弹与低弹：低弹必须跳，高弹会从头顶飞过。',
  '顶部出现警示记号后，落石随即砸下并留下碎石堆，跳过即可。',
  '第 4 关起下火山灰：待在突出岩檐正下方即可免伤。',
  '共 5 关，速度与危险密度逐关提升；血量 3 点，过关回满。',
  'P 暂停，R 重开本局，H 或右下角按钮开关本说明。',
]

/** 玩家屏幕中心是否处于火山灰窗口内（渲染层轻算，纯读）。 */
function inHailView(state: VolcanoState): boolean {
  const center = state.x + PLAYER_X + PLAYER_W / 2
  for (const h of state.hails) {
    if (center >= h.from && center < h.to) return true
  }
  return false
}

/** 画一帧。每个状态分支都有画面：正常跑 / 暂停 / 失败 / 通关。 */
export function renderVolcano(ctx: CanvasRenderingContext2D, state: VolcanoState, opts: RenderOptions): void {
  const now = performance.now()
  const dtMs = Math.min(50, Math.max(0, now - prevNow))
  prevNow = now
  const cfg = LEVELS[state.level]!
  drawSky(ctx, state)
  drawVolcano(ctx, state)
  drawGround(ctx, state)
  drawSafeZone(ctx, state)
  for (const oh of state.overhangs) drawOverhang(ctx, oh.wx - state.x, oh.w)
  for (const ob of state.obstacles) {
    if (ob.kind === 'crack') drawCrack(ctx, ob.wx - state.x, ob.w)
    else drawFaller(ctx, ob, state.x)
  }
  for (const rock of state.rocks) drawRock(ctx, rock.wx - state.x, rock.y, state.time, rock.kind)
  if (inHailView(state)) drawHail(ctx, state, dtMs)
  drawPlayer(ctx, state)
  // 掉血与通关的粒子反馈。
  if (state.hp < prevHp) particles.burst(PLAYER_X + PLAYER_W / 2, state.y + PLAYER_H / 2, THEME.bad, 14, 160)
  if (state.won && state.hp !== 0) particles.burst(PLAYER_X + PLAYER_W / 2, state.y + PLAYER_H / 2, THEME.good, 18, 190)
  prevHp = state.hp
  particles.tick(ctx, dtMs)
  drawHud(ctx, state, cfg)
  if (opts.paused && !state.over) {
    drawOverlay(ctx, VIEW_W, VIEW_H, '暂停', '按 P 继续奔跑 · 说明随时可看', THEME.gold)
  } else if (state.won) {
    drawOverlay(ctx, VIEW_W, VIEW_H, '成功逃生', '5 关全部通过 · 按空格再来一局', THEME.good)
  } else if (state.over) {
    drawOverlay(ctx, VIEW_W, VIEW_H, '游戏结束', '第 ' + (state.level + 1) + ' 关倒下 · 按空格重新开始', THEME.bad)
  }
  drawHelpButton(ctx, opts.helpOpen)
  if (opts.helpOpen) drawHelpPanel(ctx)
}

/** 夜空暖色渐变（火山之夜）。 */
function drawSky(ctx: CanvasRenderingContext2D, state: VolcanoState): void {
  const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H)
  sky.addColorStop(0, '#221420')
  sky.addColorStop(0.62, '#2b1a22')
  sky.addColorStop(1, '#15151b')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  // 远处滚动烟幕：随时间向左漂的暗紫圆斑。
  ctx.globalAlpha = 0.16
  ctx.fillStyle = '#4a3348'
  for (let i = 0; i < 5; i += 1) {
    const drift = (VIEW_W + 200 - (state.time * 9 + i * 167) % (VIEW_W + 200))
    ctx.beginPath()
    ctx.ellipse(drift, 36 + (i % 3) * 22, 70 + (i % 2) * 22, 16, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

/** 左侧喷发的火山剪影：山体 + 岩浆口辉光 + 腾起烟柱。 */
function drawVolcano(ctx: CanvasRenderingContext2D, state: VolcanoState): void {
  ctx.fillStyle = '#191219'
  ctx.beginPath()
  ctx.moveTo(-40, GROUND_Y)
  ctx.lineTo(72, 44)
  ctx.lineTo(184, GROUND_Y)
  ctx.closePath()
  ctx.fill()
  // 岩浆口闪烁。
  const flare = 0.75 + 0.25 * Math.sin(state.time * 5.3)
  glow(ctx, '#f7768e', 26 * flare)
  ctx.fillStyle = accent(4)
  ctx.beginPath()
  ctx.ellipse(72, 46, 13, 6, 0, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)
  // 烟柱：三团上飘的烟。
  ctx.globalAlpha = 0.5
  ctx.fillStyle = '#3a2c3c'
  for (let i = 0; i < 3; i += 1) {
    const rise = (state.time * 34 + i * 26) % 90
    ctx.beginPath()
    ctx.ellipse(72 + (i - 1) * 10, 40 - rise, 15 + i * 6, 8 + rise * 0.06, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

/** 地面：暗色岩地 + 随滚动位移的刻痕。 */
function drawGround(ctx: CanvasRenderingContext2D, state: VolcanoState): void {
  ctx.fillStyle = '#241a26'
  ctx.fillRect(0, GROUND_Y, VIEW_W, VIEW_H - GROUND_Y)
  ctx.fillStyle = '#33253a'
  ctx.fillRect(0, GROUND_Y, VIEW_W, 3)
  const gap = 46
  const offset = state.x % gap
  ctx.fillStyle = '#2e2133'
  for (let x = -offset; x < VIEW_W; x += gap) ctx.fillRect(x, GROUND_Y + 14, 20, 3)
  ctx.globalAlpha = 0.5
  for (let x = -offset - gap / 2; x < VIEW_W; x += gap) ctx.fillRect(x, GROUND_Y + 30, 12, 2)
  ctx.globalAlpha = 1
}

/** 关卡尽头的绿色安全区（接近时从右侧进入画面）。 */
function drawSafeZone(ctx: CanvasRenderingContext2D, state: VolcanoState): void {
  const cfg = LEVELS[state.level]!
  const sx = cfg.len - state.x
  if (sx >= VIEW_W) return
  const x0 = Math.max(-2, sx)
  const w = VIEW_W - x0
  if (w <= 0) return
  glow(ctx, THEME.good, 14)
  ctx.fillStyle = 'rgba(158,206,106,0.16)'
  ctx.fillRect(x0, 0, w, GROUND_Y)
  noGlow(ctx)
  ctx.strokeStyle = THEME.good
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(sx, 0)
  ctx.lineTo(sx, GROUND_Y)
  ctx.stroke()
  ctx.fillStyle = THEME.good
  for (let y = 12; y < GROUND_Y; y += 28) ctx.fillRect(sx + 4, y, 10, 5)
}

/** 岩檐：悬在半空的岩脊，灰雹天站在其下免伤。 */
function drawOverhang(ctx: CanvasRenderingContext2D, sx: number, w: number): void {
  if (sx > VIEW_W || sx + w < 0) return
  ctx.fillStyle = '#3c2b44'
  roundRectPath(ctx, sx, 84, w, 12, 4)
  ctx.fill()
  ctx.fillStyle = '#55406a'
  ctx.fillRect(sx + 3, 84, w - 6, 3)
  ctx.strokeStyle = 'rgba(226,226,238,0.18)'
  ctx.lineWidth = 1
  ctx.strokeRect(sx - 6, 96, 3, 9)
  ctx.strokeRect(sx + w + 3, 96, 3, 9)
}

/** 地面岩浆裂缝：发红辉光 + 内部亮纹。 */
function drawCrack(ctx: CanvasRenderingContext2D, sx: number, w: number): void {
  if (sx > VIEW_W || sx + w < 0) return
  glow(ctx, accent(4), 12)
  ctx.fillStyle = '#c1431f'
  roundRectPath(ctx, sx, GROUND_Y - 8, w, 8, 3)
  ctx.fill()
  noGlow(ctx)
  ctx.fillStyle = '#ff9e64'
  ctx.fillRect(sx + 4, GROUND_Y - 6, w - 8, 2)
  ctx.fillStyle = '#ffd9a0'
  ctx.fillRect(sx + w * 0.3, GROUND_Y - 5, 5, 1.5)
  ctx.fillRect(sx + w * 0.7, GROUND_Y - 6, 4, 1.5)
}

/** 落石：警示记号（顶部闪烁）/ 下落巨石 / 砸地碎石堆。 */
function drawFaller(ctx: CanvasRenderingContext2D, f: { phase: string; wx: number; y: number; life: number }, x: number): void {
  const sx = f.wx - x
  if (sx < -60 || sx > VIEW_W + 60) return
  if (f.phase === 'warn') {
    const blink = Math.floor(performance.now() / 140) % 2 === 0
    if (blink) {
      glow(ctx, THEME.gold, 10)
      ctx.fillStyle = THEME.gold
      ctx.beginPath()
      ctx.moveTo(sx + 2, 26)
      ctx.lineTo(sx + 14, 8)
      ctx.lineTo(sx + 26, 26)
      ctx.closePath()
      ctx.fill()
      noGlow(ctx)
      ctx.fillStyle = '#15151b'
      ctx.fillRect(sx + 12, 13, 4, 8)
      ctx.fillRect(sx + 12, 23, 4, 2)
    }
    ctx.strokeStyle = 'rgba(224,175,104,0.5)'
    ctx.setLineDash([5, 6])
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(sx + 14, 28)
    ctx.lineTo(sx + 14, GROUND_Y)
    ctx.stroke()
    ctx.setLineDash([])
    return
  }
  if (f.phase === 'fall') {
    glow(ctx, '#b06a4a', 8)
    ctx.fillStyle = '#7a4a38'
    roundRectPath(ctx, sx - 8, f.y, 34, 20, 5)
    ctx.fill()
    noGlow(ctx)
    ctx.fillStyle = '#9c6250'
    ctx.fillRect(sx - 5, f.y + 3, 10, 6)
    return
  }
  if (f.phase === 'rubble') {
    ctx.fillStyle = '#5d4256'
    ctx.beginPath()
    ctx.moveTo(sx - 14, GROUND_Y)
    ctx.lineTo(sx - 6, GROUND_Y - 16)
    ctx.lineTo(sx + 4, GROUND_Y - 10)
    ctx.lineTo(sx + 14, GROUND_Y - 15)
    ctx.lineTo(sx + 22, GROUND_Y)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#77547a'
    ctx.fillRect(sx - 4, GROUND_Y - 12, 6, 5)
    ctx.fillRect(sx + 6, GROUND_Y - 8, 5, 4)
  }
}

/** 熔岩弹：旋转的辉光方岩，抛物线弹偏橙、贴地滚石偏红。 */
function drawRock(ctx: CanvasRenderingContext2D, sx: number, y: number, t: number, kind: 'lob' | 'roller'): void {
  if (sx < -60 || sx > VIEW_W + 40) return
  const color = kind === 'lob' ? '#ff9e64' : '#f7768e'
  const body = kind === 'lob' ? '#8a4a2a' : '#8a2a3a'
  ctx.save()
  ctx.translate(sx + ROCK_SIZE / 2, y + ROCK_SIZE / 2)
  ctx.rotate(t * 7)
  glow(ctx, color, 12)
  ctx.fillStyle = body
  roundRectPath(ctx, -ROCK_SIZE / 2, -ROCK_SIZE / 2, ROCK_SIZE, ROCK_SIZE, 5)
  ctx.fill()
  noGlow(ctx)
  ctx.fillStyle = color
  ctx.fillRect(-ROCK_SIZE / 2 + 4, -ROCK_SIZE / 2 + 4, 6, 5)
  ctx.fillRect(-2, 2, 5, 6)
  ctx.restore()
  // 滚石身后余辉拖尾。
  if (kind === 'roller') {
    ctx.globalAlpha = 0.28
    ctx.fillStyle = color
    ctx.fillRect(sx - 26, y + 6, 20, 8)
    ctx.globalAlpha = 1
  }
}

/** 火山灰雹：斜落的灰点短划。 */
function drawHail(ctx: CanvasRenderingContext2D, state: VolcanoState, dtMs: number): void {
  ctx.strokeStyle = 'rgba(158,159,178,0.55)'
  ctx.lineWidth = 1.5
  const n = 30
  for (let i = 0; i < n; i += 1) {
    const seed = i * 47.3
    const fall = (seed * 7 + (state.time * 560 + i * 31) % 300) % (VIEW_H + 40)
    const x = ((seed * 13 + i * 23) % (VIEW_W + 40)) - 20
    const y = fall - 20
    if (y < 0 || y > GROUND_Y) continue
    ctx.globalAlpha = 0.4
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x - 4, y + 12)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  void dtMs
}

/** 玩家小人：身体 + 头 + 交替双腿；无敌期闪烁隐现。 */
function drawPlayer(ctx: CanvasRenderingContext2D, state: VolcanoState): void {
  if (state.invuln > 0 && Math.floor(state.time * 14) % 2 === 0 && !state.over) return
  const x = PLAYER_X
  const y = state.y
  const phase = state.onGround ? Math.floor(state.time * 15) % 2 : 0
  const bodyColor = '#e2e2ee'
  ctx.fillStyle = '#4a4a58'
  ctx.fillRect(x - 7, y - 2, 5, 16)
  ctx.fillStyle = bodyColor
  glow(ctx, bodyColor, 8)
  roundRectPath(ctx, x + 3, y + 10, 16, 18, 4)
  ctx.fill()
  noGlow(ctx)
  // 头 + 惊恐表情朝向右。
  ctx.fillStyle = bodyColor
  ctx.beginPath()
  ctx.arc(x + 21, y + 7, 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#15151b'
  ctx.fillRect(x + 22, y + 4, 2.5, 3)
  ctx.fillRect(x + 27, y + 4, 2, 3)
  ctx.fillRect(x + 24, y + 11, 4, 1.6)
  // 跑动双腿（滞空时前后张开）。
  const legTop = y + 27
  const lA = state.onGround ? (phase === 0 ? 9 : 4) : 7
  const lB = state.onGround ? (phase === 0 ? 4 : 9) : 3
  ctx.fillStyle = bodyColor
  ctx.fillRect(x + 4, legTop, 6, lA)
  ctx.fillRect(x + 13, legTop, 6, lB)
  ctx.fillRect(x + 3, legTop + lA - 3, 8, 3)
  ctx.fillRect(x + 12, legTop + lB - 3, 8, 3)
}

/** 顶部 HUD：关卡（左）、血量心形（中部）、进度条（中上）、剩余距离（右对齐）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: VolcanoState, cfg: { len: number }): void {
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  ctx.fillText('第 ' + (state.level + 1) + '/5 关', 14, 24)
  // 血量：3 颗心形（满心 accent 红、空心描边），纯形状不与文字同带冲突。
  for (let i = 0; i < 3; i += 1) {
    const hx = 104 + i * 22
    const filled = i < state.hp
    ctx.fillStyle = filled ? '#f7768e' : 'rgba(226,226,238,0.16)'
    drawHeart(ctx, hx, 12, 9, filled)
  }
  // 火山灰计量条（仅裸露累积时可见）。
  if (state.ash > 0.02) {
    ctx.fillStyle = 'rgba(226,226,238,0.14)'
    ctx.fillRect(14, 34, 64, 5)
    ctx.fillStyle = '#9f9fb2'
    ctx.fillRect(14, 34, Math.round(64 * Math.min(1, state.ash / 0.6)), 5)
  }
  // 进度条：起点旗到安全区。
  const barX = 240
  const barW = 200
  ctx.fillStyle = 'rgba(226,226,238,0.14)'
  roundRectPath(ctx, barX, 15, barW, 8, 4)
  ctx.fill()
  const prog = Math.min(1, Math.max(0, (state.x + PLAYER_X) / cfg.len))
  ctx.fillStyle = accent(4)
  roundRectPath(ctx, barX, 15, Math.max(4, Math.round(barW * prog)), 8, 4)
  ctx.fill()
  // 剩余距离：右对齐动态文本（数值变化不影响左缘元素）。
  const remain = Math.max(0, Math.ceil((cfg.len - state.x - PLAYER_X) / 10))
  hudPair(ctx, VIEW_W - 14, 24, '剩余', remain + 'm', 'right')
}

/** 一颗心（两圆一三角）。 */
function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, filled: boolean): void {
  ctx.beginPath()
  ctx.arc(x - r / 2, y + r / 2, r / 2, 0, Math.PI * 2)
  ctx.arc(x + r / 2, y + r / 2, r / 2, 0, Math.PI * 2)
  ctx.moveTo(x - r, y + r / 2 + 1)
  ctx.lineTo(x + r, y + r / 2 + 1)
  ctx.lineTo(x, y + r * 1.9)
  ctx.closePath()
  ctx.fill()
  if (!filled) {
    ctx.strokeStyle = 'rgba(226,226,238,0.35)'
    ctx.lineWidth = 1
    ctx.stroke()
  }
}

/** 右下角 60x24 说明按钮。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, open: boolean): void {
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = open ? accent(0) : THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = open ? '#15151b' : THEME.text
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(open ? '关闭' : '说明', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + 16)
}

/** 帮助面板（渲染最末尾、盖在一切之上，任何阶段可开合）。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  const w = 560
  const h = 300
  const x = (VIEW_W - w) / 2
  const y = (VIEW_H - h) / 2
  roundRectPath(ctx, x, y, w, h, 10)
  ctx.fillStyle = 'rgba(20,20,30,0.96)'
  ctx.fill()
  ctx.strokeStyle = accent(4)
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 20px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('火山大逃亡 玩法说明', VIEW_W / 2, y + 38)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, x + 26, y + 74 + i * 24)
  }
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('点右下角「说明」或按 H 关闭 · 暂停时也能看', VIEW_W / 2, y + h - 16)
}
