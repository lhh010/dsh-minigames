import { describe, expect, it } from 'vitest'
import {
  createState,
  step,
  mulberry32,
  LEVELS,
  LANTERN_SCORE,
  LOOP_SCORE,
  WIN_BONUS,
  STALL_MS,
  VIEW_W,
  type KiteState,
} from '../src/client/games/kite/engine.ts'

/** 贪心 bot:模型反馈控制——锚点移到目标浮灯上风侧、收放线对准高度、维持中段张力、垂直躲避飞鸟。 */
function botStep(s: KiteState, dtMs: number): void {
  const alive = s.lanterns.filter((l) => !l.collected)
  let targetX = s.anchorX
  let dl = 0
  if (alive.length > 0) {
    let best = alive[0]!
    let bd = Infinity
    for (const l of alive) {
      const dd = (l.x - s.kx) * (l.x - s.kx) + (l.y - s.ky) * (l.y - s.ky)
      if (dd < bd) { bd = dd; best = l }
    }
    targetX = Math.min(VIEW_W - 24, Math.max(24, best.x - 0.5 * s.L))
    dl += ((486 - best.y) / 0.87 - s.L) * 0.04
  }
  dl += (s.tension - 0.3) * 1.2
  const d = Math.hypot(s.kx - s.anchorX, s.ky - 486)
  if (d < s.L - 30) dl -= 0.8
  for (const b of s.birds) {
    if (Math.abs(b.x - s.kx) < 170 && Math.abs(b.y - s.ky) < 50) {
      dl = b.y > s.ky ? 1 : -1
    }
  }
  step(s, dtMs, targetX, Math.max(-1, Math.min(1, dl)))
}

/** 跑满整局(上限 70 秒模拟),返回终局状态。 */
function runBot(seed: number, level = 1): KiteState {
  const s = createState(seed, level)
  let frames = 0
  while (s.over === null && frames < 70 * 60) {
    botStep(s, 16.7)
    frames += 1
  }
  return s
}

describe('kite 风筝逻辑', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(42)
    const b = mulberry32(42)
    const seqA = Array.from({ length: 8 }, () => a())
    const seqB = Array.from({ length: 8 }, () => b())
    expect(seqA).toEqual(seqB)
    expect(mulberry32(43)()).not.toBe(seqA[0])
  })

  it('createState 初始不变量', () => {
    const s = createState(11)
    expect(s.over).toBeNull()
    expect(s.level).toBe(1)
    expect(s.score).toBe(0)
    expect(s.collected).toBe(0)
    expect(s.lanterns).toHaveLength(LEVELS[0]!.lanterns)
    expect(s.L).toBeGreaterThanOrEqual(60)
    expect(s.L).toBeLessThanOrEqual(420)
    expect(s.paused).toBe(false)
    expect(s.help).toBe(false)
  })

  it('同种子同输入轨迹确定', () => {
    const run = (): number[] => {
      const s = createState(202)
      const out: number[] = []
      for (let i = 0; i < 300; i += 1) {
        step(s, 16.7, 400 + Math.sin(i / 20) * 120, i % 2 === 0 ? 0.3 : -0.3)
        out.push(Math.round(s.kx * 10), Math.round(s.ky * 10), Math.round(s.score))
      }
      return out
    }
    expect(run()).toEqual(run())
  })

  it('bot 会收浮灯且计分守恒', () => {
    const s = runBot(11)
    expect(s.collected).toBeGreaterThan(0)
    expect(s.score).toBeGreaterThanOrEqual(s.collected * LANTERN_SCORE)
  })

  it('时间耗尽判负 timeout', () => {
    const s = createState(7)
    s.time = 0
    step(s, 16.7, s.anchorX, 0)
    expect(s.over).toBe('timeout')
  })

  it('持续超限拉伸断线 break', () => {
    const s = createState(7)
    s.birds = []
    for (let i = 0; i < 30 && s.over === null; i += 1) {
      step(s, 16.7, s.anchorX, 0)
      // 每步重置到超限拉伸位置,模拟外力持续拉扯,让 stretchMs 连续积累。
      s.kx = s.anchorX + s.L * 3
      s.ky = 80
      s.vx = 0
      s.vy = 0
    }
    expect(s.over).toBe('break')
  })

  it('无风松弛失速坠线 stall', () => {
    const s = createState(7)
    s.L = 420
    s.kx = s.anchorX
    s.ky = 220
    s.vx = 0
    s.vy = 30
    s.birds = []
    for (let i = 0; i < 200; i += 1) {
      step(s, 16.7, s.anchorX, 0)
      // 每步压回无风(阵风目标会被周期重掷,这里持续钳制),模拟长时间失去风力。
      s.gust = -95
      s.gustTarget = -95
      if (s.over !== null) break
    }
    expect(s.over).toBe('stall')
  })

  it('撞鸟判负 bird', () => {
    const s = createState(7)
    const bird = s.birds[0]!
    bird.x = s.kx
    bird.y = s.ky
    for (let i = 0; i < 10 && s.over === null; i += 1) step(s, 16.7, s.anchorX, 0)
    expect(s.over).toBe('bird')
  })

  it('终局计分:浮灯分+时间加成+特技圈+通关奖全部入账', () => {
    const s = runBot(11)
    expect(s.over).toBe('win')
    expect(s.score).toBeGreaterThanOrEqual(s.collected * LANTERN_SCORE + WIN_BONUS)
    // 去掉浮灯、特技、通关奖励后的余项必须是偶数(每关剩余秒×2)。
    const rest = s.score - s.collected * LANTERN_SCORE - s.loops * LOOP_SCORE - WIN_BONUS
    expect(rest).toBeGreaterThanOrEqual(0)
    expect(rest % 2).toBe(0)
  })

  it('bot 三种子全关通关(可赢性)', () => {
    for (const seed of [11, 202, 30007]) {
      const s = runBot(seed)
      expect(s.over).toBe('win')
      expect(s.level).toBe(LEVELS.length)
      expect(s.score).toBeGreaterThan(0)
    }
  })

  it('关卡难度单调递增(浮灯数或阵风)', () => {
    for (let i = 1; i < LEVELS.length; i += 1) {
      const prev = LEVELS[i - 1]!
      const cur = LEVELS[i]!
      expect(cur.lanterns).toBeGreaterThanOrEqual(prev.lanterns)
      expect(cur.gust).toBeGreaterThanOrEqual(prev.gust)
    }
  })
})
