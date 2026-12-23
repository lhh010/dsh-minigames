/**
 * 通用过关展示:多关卡游戏过关时,引擎的 arrive() 会立即 Object.assign 到下一关,
 * 用户看到的是「一闪而过」。本模块在 index 的帧循环层拦截:检测到 state.level 跳变
 * 时冻结模拟、清掉飞行物、在最顶层画「第 N 关过关」横幅停留 INTERLUDE_S 秒,再继续。
 * 引擎零改动;所有多关卡游戏统一行为。
 */

import { THEME, roundRectPath } from './theme.ts'

/** 过关横幅停留秒数。 */
export const INTERLUDE_S = 1.8

export interface Interlude {
  /** 剩余停留秒数(0 = 不在展示中)。 */
  t: number
  /** 刚通过的关卡号(1 基)。 */
  cleared: number
  /** 上一帧的 level(用于检测跳变)。 */
  lastLevel: number
}

export function createInterlude(): Interlude {
  return { t: 0, cleared: 0, lastLevel: 0 }
}

/**
 * 每帧调用:检测 level 跳变并倒数。
 * @param it - 展示状态。
 * @param level - 当前 state.level。
 * @param dt - 帧间隔。
 * @returns true 表示正在展示中(调用方应跳过 step)。
 */
export function tickInterlude(it: Interlude, level: number, dt: number): boolean {
  if (level !== it.lastLevel) {
    // 只在 level 前进时触发展示;倒退 = 重开一局(R),静默同步即可。
    if (level < it.lastLevel) {
      it.lastLevel = level
      it.t = 0
      return false
    }
    it.cleared = it.lastLevel + 1
    it.t = INTERLUDE_S
    it.lastLevel = level
    return true
  }
  if (it.t > 0) {
    it.t = Math.max(0, it.t - dt)
    return it.t > 0
  }
  return false
}

/** 展示中每帧调用:画半透明遮罩 + 横幅。 */
export function drawInterlude(ctx: CanvasRenderingContext2D, it: Interlude, w: number, h: number): void {
  if (it.t <= 0) return
  const k = Math.min(1, (INTERLUDE_S - it.t) / 0.25, it.t / 0.3)
  ctx.globalAlpha = Math.max(0, Math.min(1, k))
  ctx.fillStyle = 'rgba(13,13,20,0.6)'
  ctx.fillRect(0, 0, w, h)
  const bw = 300
  const bh = 90
  const bx = (w - bw) / 2
  const by = (h - bh) / 2
  roundRectPath(ctx, bx, by, bw, bh, 16)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.textAlign = 'center'
  ctx.font = 'bold 26px system-ui, sans-serif'
  ctx.fillStyle = THEME.gold
  ctx.fillText('第 ' + it.cleared + ' 关 过关!', w / 2, by + 40)
  ctx.font = '500 14px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('下一关马上开始…', w / 2, by + 68)
  ctx.globalAlpha = 1
}

/** 重置(新开一局时调用)。 */
export function resetInterlude(it: Interlude, level: number): void {
  it.t = 0
  it.cleared = 0
  it.lastLevel = level
}
