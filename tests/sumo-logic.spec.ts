import { describe, expect, it } from 'vitest'
import {
  DISK_R,
  MAX_LEVEL,
  OPPONENTS_PER_LEVEL,
  RING_CX,
  RING_CY,
  RING_R,
  massOfLevel,
  mulberry32,
  collide,
  createState,
  step,
  tierOf,
  type SumoInput,
  type SumoState,
} from '../src/client/games/sumo/engine.ts'

const IDLE: SumoInput = { ax: 0, ay: 0 }

/** 取「圆内位置占比」:0=圆心,1=边缘,>1=出圈。 */
function ringRatio(d: { x: number, y: number }): number {
  return Math.hypot(d.x - RING_CX, d.y - RING_CY) / RING_R
}

/** 机器人策略:占内侧位(圆心一侧)后朝对手外推——弹性交换把对手
 * 弹出圈而自己向圆心回退,是本局面的正解交换。 */
function botInput(s: SumoState): SumoInput {
  const toEx = s.e.x - RING_CX
  const toEy = s.e.y - RING_CY
  const eDist = Math.hypot(toEx, toEy) || 1
  // 目标点:对手与圆心连线上、靠近圆心 42px 处。
  const tx = RING_CX + (toEx / eDist) * 42
  const ty = RING_CY + (toEy / eDist) * 42
  const dx = tx - s.p.x
  const dy = ty - s.p.y
  const dist = Math.hypot(dx, dy)
  if (dist > 26) {
    return { ax: Math.abs(dx) > 8 ? Math.sign(dx) : 0, ay: Math.abs(dy) > 8 ? Math.sign(dy) : 0 }
  }
  // 就位后直冲对手(从内侧向外推)。
  const cx = s.e.x - s.p.x
  const cy = s.e.y - s.p.y
  return { ax: Math.abs(cx) > 4 ? Math.sign(cx) : 0, ay: Math.abs(cy) > 4 ? Math.sign(cy) : 0 }
}

describe('sumo 相扑推圈逻辑', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(9)
    const b = mulberry32(9)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('createState 初始不变量', () => {
    const s = createState(5)
    expect(s.phase).toBe('ready')
    expect(s.level).toBe(1)
    expect(s.opponent).toBe(0)
    expect(s.wins).toBe(0)
    expect(s.eWins).toBe(0)
    expect(s.over).toBe(false)
    expect(s.cleared).toBe(false)
    expect(ringRatio(s.p)).toBeLessThan(0.5)
    expect(ringRatio(s.e)).toBeLessThan(0.5)
    expect(s.p.vx).toBe(0)
    expect(s.p.vy).toBe(0)
  })

  it('关卡与档位单调变难', () => {
    for (let lv = 2; lv <= MAX_LEVEL; lv += 1) {
      expect(massOfLevel(lv)).toBeGreaterThan(massOfLevel(lv - 1))
    }
    expect(['reckless', 'defensive', 'baiter']).toContain(tierOf(0))
    expect(OPPONENTS_PER_LEVEL).toBe(3)
  })

  it('碰撞动量守恒(总动量交换前后不变)', () => {
    const s = createState(4)
    s.phase = 'playing'
    s.p.x = RING_CX - 20
    s.p.y = RING_CY
    s.p.vx = 120
    s.p.vy = 10
    s.e.x = RING_CX + 20
    s.e.y = RING_CY
    s.e.vx = -30
    s.e.vy = -5
    const m = massOfLevel(1)
    const px0 = s.p.vx + m * s.e.vx
    const py0 = s.p.vy + m * s.e.vy
    collide(s)
    const px1 = s.p.vx + m * s.e.vx
    const py1 = s.p.vy + m * s.e.vy
    expect(Math.abs(px1 - px0)).toBeLessThan(1e-6)
    expect(Math.abs(py1 - py0)).toBeLessThan(1e-6)
  })

  it('出圈判负:静止玩家被直冲 AI 推出圈', () => {
    const s = createState(7)
    // 快进过准备期。
    for (let i = 0; i < 180; i += 1) step(s, 1 / 60, IDLE)
    expect(s.phase).toBe('playing')
    let frames = 0
    while (s.phase === 'playing' && frames < 60 * 25) {
      step(s, 1 / 60, IDLE)
      frames += 1
    }
    expect(s.phase).toBe('roundEnd')
    expect(s.lastRoundWinner).toBe('e')
  })

  it('helpOpen 冻结模拟', () => {
    const s = createState(8)
    for (let i = 0; i < 180; i += 1) step(s, 1 / 60, IDLE)
    s.helpOpen = true
    const x0 = s.p.x
    const y0 = s.p.y
    for (let i = 0; i < 60; i += 1) step(s, 1 / 60, { ax: 1, ay: 0 })
    expect(s.p.x).toBe(x0)
    expect(s.p.y).toBe(y0)
  })

  it('机器人三种子通关(可赢性)', () => {
    for (const seed of [11, 202, 30007]) {
      const s = createState(seed)
      let frames = 0
      while (!s.over && !s.cleared && frames < 60 * 60 * 10) {
        step(s, 1 / 60, s.phase === 'playing' ? botInput(s) : IDLE)
        frames += 1
      }
      expect(s.cleared).toBe(true)
      expect(s.over).toBe(false)
      expect(s.level).toBe(MAX_LEVEL)
    }
  })
})
