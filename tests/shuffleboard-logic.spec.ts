import { describe, expect, it } from 'vitest'
import {
  AI_PROFILES,
  DISC_R,
  DISCS_PER_SIDE,
  END_X,
  HANG_X,
  LAUNCH_X,
  LAUNCH_Y,
  MAX_LEVEL,
  ROUND_END_DURATION,
  ZONE1_X,
  ZONE2_X,
  ZONE3_X,
  createState,
  mulberry32,
  powerForTravel,
  resolveCollisions,
  roundPoints,
  slide,
  step,
  zoneValue,
  type Disc,
  type ShuffleboardState,
} from '../src/client/games/shuffleboard/engine.ts'

/** 固定直瞄高分区的机器人力度：单盘停在 3 分区内，连推可堆入悬边高分区。 */
const BOT_POWER = powerForTravel(592 - LAUNCH_X)

/** 步进直到当前滑行阶段结束。 */
function settleSlide(state: ShuffleboardState): void {
  let guard = 0
  while (state.phase === 'sliding' && guard < 60 * 20) {
    step(state, 1 / 60)
    guard += 1
  }
}

describe('shuffleboard 沙壶球纯逻辑', () => {
  it('mulberry32 同种子产生确定序列', () => {
    const a = mulberry32(42)
    const b = mulberry32(42)
    expect([a(), a(), a(), a()]).toEqual([b(), b(), b(), b()])
  })

  it('createState 初始状态不变量', () => {
    const s = createState(mulberry32(7))
    expect(s.discs).toEqual([])
    expect(s.turn).toBe('P')
    expect(s.phase).toBe('aim')
    expect(s.round).toBe(1)
    expect(s.scores).toEqual([0, 0])
    expect(s.level).toBe(1)
    expect(s.over).toBe(false)
    expect(s.win).toBe(false)
    expect(s.left).toEqual([DISCS_PER_SIDE, DISCS_PER_SIDE])
  })

  it('摩擦减速使圆盘最终静止在目标高分区', () => {
    const s = createState(mulberry32(1))
    slide(s, 0, BOT_POWER)
    expect(s.phase).toBe('sliding')
    settleSlide(s)
    expect(s.discs).toHaveLength(1)
    const d = s.discs[0]!
    expect(d.off).toBe(false)
    expect(d.vx).toBe(0)
    expect(d.vy).toBe(0)
    expect(d.x).toBeGreaterThanOrEqual(ZONE3_X)
    expect(d.x).toBeLessThanOrEqual(END_X)
    expect(zoneValue(d.x)).toBe(3)
  })

  it('滑出右端尽头标记出局且计分为零', () => {
    const s = createState(mulberry32(1))
    slide(s, 0, 1)
    settleSlide(s)
    const d = s.discs[0]!
    expect(d.off).toBe(true)
    expect(d.vx).toBe(0)
    expect(d.vy).toBe(0)
    expect(zoneValue(END_X + 1)).toBe(0)
    expect(roundPoints(s)).toEqual({ p: 0, a: 0 })
  })

  it('盘间弹性碰撞严格守恒总动量并分离重叠', () => {
    const discs: Disc[] = [
      { x: 300, y: LAUNCH_Y, vx: 180, vy: 25, owner: 'P', off: false },
      { x: 300 + DISC_R * 1.6, y: LAUNCH_Y + 6, vx: -40, vy: -15, owner: 'A', off: false },
    ]
    const px0 = discs[0]!.vx + discs[1]!.vx
    const py0 = discs[0]!.vy + discs[1]!.vy
    const hit = resolveCollisions(discs)
    expect(hit).not.toBeNull()
    const px1 = discs[0]!.vx + discs[1]!.vx
    const py1 = discs[0]!.vy + discs[1]!.vy
    expect(Math.abs(px1 - px0)).toBeLessThan(1e-9)
    expect(Math.abs(py1 - py0)).toBeLessThan(1e-9)
    const sep = Math.hypot(discs[1]!.x - discs[0]!.x, discs[1]!.y - discs[0]!.y)
    expect(sep).toBeGreaterThanOrEqual(DISC_R * 2 - 1e-6)
  })

  it('高速碰撞可将对手高分盘撞出尽头使其失分', () => {
    const s = createState(mulberry32(3))
    s.discs.push({ x: ZONE3_X + 36, y: LAUNCH_Y, vx: 0, vy: 0, owner: 'A', off: false })
    slide(s, 0, 0.96)
    settleSlide(s)
    expect(s.discs[0]!.off).toBe(true)
    expect(roundPoints(s).a).toBe(0)
  })

  it('悬边区与回合计分规则正确（仅最远盘所属一方计全部分区盘）', () => {
    expect(zoneValue(ZONE1_X - 1)).toBe(0)
    expect(zoneValue(ZONE1_X + 5)).toBe(1)
    expect(zoneValue(ZONE2_X + 5)).toBe(2)
    expect(zoneValue(ZONE3_X + 5)).toBe(3)
    expect(zoneValue(HANG_X + 2)).toBe(4)
    expect(zoneValue(END_X + 0.5)).toBe(0)

    const s = createState(mulberry32(5))
    s.discs = [
      { x: ZONE3_X + 10, y: LAUNCH_Y, vx: 0, vy: 0, owner: 'P', off: false },
      { x: ZONE1_X + 12, y: LAUNCH_Y - 30, vx: 0, vy: 0, owner: 'P', off: false },
      { x: ZONE2_X + 20, y: LAUNCH_Y + 30, vx: 0, vy: 0, owner: 'A', off: false },
      { x: END_X + 15, y: LAUNCH_Y, vx: 0, vy: 0, owner: 'A', off: true },
    ]
    expect(roundPoints(s)).toEqual({ p: 4, a: 0 })

    // 蓝方放入悬边 4 分盘，反超成为最远盘，红方所有盘归零。
    s.discs.push({ x: HANG_X + 4, y: LAUNCH_Y + 50, vx: 0, vy: 0, owner: 'A', off: false })
    expect(roundPoints(s)).toEqual({ p: 0, a: 6 })

    // 双方最远盘坐标完全并列时均不得分。
    s.discs.push({ x: HANG_X + 4, y: LAUNCH_Y - 50, vx: 0, vy: 0, owner: 'P', off: false })
    expect(roundPoints(s)).toEqual({ p: 0, a: 0 })
  })

  it('双方交替滑完 8 枚圆盘后结算并切换先手进入下一回合', () => {
    const s = createState(mulberry32(2))
    let ticks = 0
    while (s.phase !== 'roundEnd' && ticks < 60 * 60) {
      if (s.phase === 'aim' && s.turn === 'P') slide(s, 0, BOT_POWER)
      step(s, 1 / 60)
      ticks += 1
    }
    expect(s.phase).toBe('roundEnd')
    expect(s.left).toEqual([0, 0])
    expect(s.discs).toHaveLength(DISCS_PER_SIDE * 2)
    expect(s.scores[0] + s.scores[1]).toBe(1)
    step(s, ROUND_END_DURATION + 0.05)
    expect(s.round).toBe(2)
    expect(s.phase).toBe('aim')
    expect(s.turn).toBe('A')
  })

  it('5 名 AI 对手技能参数随关卡单调递增', () => {
    expect(AI_PROFILES).toHaveLength(MAX_LEVEL)
    expect(MAX_LEVEL).toBe(5)
    for (let i = 1; i < AI_PROFILES.length; i += 1) {
      const prev = AI_PROFILES[i - 1]!
      const cur = AI_PROFILES[i]!
      expect(cur.targetX).toBeGreaterThan(prev.targetX)
      expect(cur.knockChance).toBeGreaterThan(prev.knockChance)
      expect(cur.angleNoise).toBeLessThan(prev.angleNoise)
      expect(cur.powerNoise).toBeLessThan(prev.powerNoise)
      expect(cur.knockNoise).toBeLessThan(prev.knockNoise)
    }
  })

  it('固定直瞄高分区机器人可在 3 个种子上通关全部 5 关 AI（可赢性）', () => {
    for (const seed of [2, 5, 9]) {
      const s = createState(mulberry32(seed))
      let ticks = 0
      while (!s.over && ticks < 30 * 60 * 10) {
        if (s.phase === 'aim' && s.turn === 'P') slide(s, 0, BOT_POWER)
        step(s, 1 / 30)
        ticks += 1
      }
      expect(s.over).toBe(true)
      expect(s.win).toBe(true)
      expect(s.level).toBe(MAX_LEVEL)
      expect(s.points[0]).toBeGreaterThan(0)
    }
  })
})
