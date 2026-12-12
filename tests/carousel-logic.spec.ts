/**
 * 旋转木马纯逻辑单元测试：覆盖切线速度正交性、直线飞行、目标环命中与分值、
 * 脱靶回收、关中反转、预算耗尽、关卡递进、暂停/帮助冻结与三随机种子机器人
 * 通关验证。不依赖 DOM 或 canvas。
 */
import { describe, expect, it } from 'vitest'
import {
  ARENA_R,
  BUDGET_BONUS,
  CAROUSEL_R,
  CX,
  CY,
  HORSE_R,
  LEVELS,
  LEVEL_COUNT,
  createState,
  hoopPoints,
  horsePosition,
  mulberry32,
  normalizeAngle,
  release,
  signedAngleDiff,
  step,
  type CarouselState,
  type Hoop,
} from '../src/client/games/carousel/engine.ts'

/** 选取当前分值最高（同分取半径更大）的未命中目标环。 */
function pickBestHoop(state: CarouselState): Hoop | null {
  let best: Hoop | null = null
  for (let i = 0; i < state.hoops.length; i += 1) {
    const h = state.hoops[i]!
    if (h.hit) continue
    if (best === null || h.points > best.points || (h.points === best.points && h.r > best.r)) {
      best = h
    }
  }
  return best
}

/** 计算令当前旋转方向下的前向切线精准穿过目标环心的释放角度。 */
function tangentReleaseAngle(hoop: Hoop, dir: 1 | -1): number {
  const phi = Math.atan2(hoop.y - CY, hoop.x - CX)
  const dist = Math.hypot(hoop.x - CX, hoop.y - CY)
  const alpha = Math.acos(HORSE_R / dist)
  return normalizeAngle(phi - dir * alpha)
}

/** 计算从某角释放时切线射线是否会击中指定点（返回点到前向切线射线的最小距离）。 */
function missDistanceToPoint(angle: number, dir: 1 | -1, px: number, py: number): number {
  const p0 = horsePosition(angle, HORSE_R)
  const ux = -Math.sin(angle) * dir
  const uy = Math.cos(angle) * dir
  const dx = px - p0.x
  const dy = py - p0.y
  const proj = dx * ux + dy * uy
  if (proj <= 0) return Math.hypot(dx, dy)
  return Math.hypot(dx - ux * proj, dy - uy * proj)
}

describe('carousel 旋转木马纯逻辑', () => {
  it('mulberry32 同种子确定性与初始关卡状态不变量', () => {
    const a = mulberry32(42)
    const b = mulberry32(42)
    expect([a(), a(), a(), a()]).toEqual([b(), b(), b(), b()])

    const s = createState(mulberry32(101))
    expect(s.level).toBe(1)
    expect(s.omega).toBe(LEVELS[0]!.omega)
    expect(s.dir).toBe(1)
    expect(s.ball).toBeNull()
    expect(s.hits).toBe(0)
    expect(s.targetHits).toBe(LEVELS[0]!.targetHits)
    expect(s.budget).toBe(LEVELS[0]!.budget)
    expect(s.over).toBe(false)
    expect(s.win).toBe(false)
    expect(s.phase).toBe('playing')
    expect(s.hoops.length).toBe(LEVELS[0]!.hoopCount)

    for (let i = 0; i < s.hoops.length; i += 1) {
      const h = s.hoops[i]!
      expect(h.dist - h.r).toBeGreaterThan(CAROUSEL_R)
      expect(h.dist + h.r).toBeLessThanOrEqual(ARENA_R)
      expect(h.hit).toBe(false)
    }
  })

  it('脱手速度严格沿切线方向（与径向点积为零且速率等于 ω·r）', () => {
    const angles = [0, 0.73, Math.PI / 2, 2.41, Math.PI, 4.95]
    const dirs: readonly (1 | -1)[] = [1, -1]
    for (let d = 0; d < dirs.length; d += 1) {
      for (let i = 0; i < angles.length; i += 1) {
        const s = createState(mulberry32(7 + i))
        s.dir = dirs[d]!
        s.angle = angles[i]!
        expect(release(s)).toBe(true)
        expect(s.ball).not.toBeNull()
        const ball = s.ball!
        const rx = ball.x - CX
        const ry = ball.y - CY
        const radialLen = Math.hypot(rx, ry)
        expect(radialLen).toBeCloseTo(HORSE_R, 9)
        // 径向单位向量与脱手速度的点积必须为 0。
        const dot = (rx / radialLen) * ball.vx + (ry / radialLen) * ball.vy
        expect(Math.abs(dot)).toBeLessThan(1e-9)
        // 速率严格等于 omega * HORSE_R。
        expect(Math.hypot(ball.vx, ball.vy)).toBeCloseTo(s.omega * HORSE_R, 9)
      }
    }
  })

  it('圆球脱手后沿直线匀速飞行（且不受关中转盘反转干扰）', () => {
    const s = createState(mulberry32(31))
    // 清空目标环以单独观测长距离直线轨迹。
    s.hoops = []
    s.angle = 0.5
    s.reverseTimer = 0.08
    expect(release(s)).toBe(true)
    const x0 = s.ball!.x
    const y0 = s.ball!.y
    const vx0 = s.ball!.vx
    const vy0 = s.ball!.vy

    const dt = 1 / 60
    let elapsed = 0
    for (let k = 0; k < 20; k += 1) {
      step(s, dt)
      elapsed += dt
      expect(s.ball).not.toBeNull()
      expect(s.ball!.vx).toBe(vx0)
      expect(s.ball!.vy).toBe(vy0)
      expect(s.ball!.x).toBeCloseTo(x0 + vx0 * elapsed, 6)
      expect(s.ball!.y).toBeCloseTo(y0 + vy0 * elapsed, 6)
    }
    // 期间转盘已发生反转，但飞行球速度保持不变。
    expect(s.reverseCount).toBeGreaterThanOrEqual(1)
  })

  it('目标环命中检测与分值规则（越远、越小分值越高）', () => {
    expect(hoopPoints(184, 20)).toBeGreaterThan(hoopPoints(134, 20))
    expect(hoopPoints(160, 16)).toBeGreaterThan(hoopPoints(160, 25))

    const s = createState(mulberry32(55))
    const target = s.hoops[0]!
    // 仅保留单个目标环，排除其他环遮挡，精确验证命中行为。
    s.hoops = [target]
    s.angle = tangentReleaseAngle(target, s.dir)
    expect(release(s)).toBe(true)

    let frames = 0
    while (s.ball !== null && frames < 240) {
      step(s, 1 / 60)
      frames += 1
    }
    expect(target.hit).toBe(true)
    expect(s.hits).toBe(1)
    expect(s.score).toBe(target.points)
    expect(s.ball).toBeNull()
  })

  it('脱靶飞出边界不计分且正确回收圆球', () => {
    const s = createState(mulberry32(88))
    // 仅保留一个远在反向象限的环，确保脱手后必脱靶。
    const solo = s.hoops[0]!
    s.hoops = [solo]
    const hitAngle = tangentReleaseAngle(solo, s.dir)
    const missAngle = normalizeAngle(hitAngle + Math.PI)
    expect(missDistanceToPoint(missAngle, s.dir, solo.x, solo.y)).toBeGreaterThan(solo.r + 10)
    s.angle = missAngle
    const budgetBefore = s.budget
    expect(release(s)).toBe(true)
    expect(s.budget).toBe(budgetBefore - 1)

    let frames = 0
    while (s.ball !== null && frames < 300) {
      step(s, 1 / 60)
      frames += 1
    }
    expect(s.ball).toBeNull()
    expect(s.hits).toBe(0)
    expect(s.score).toBe(0)
    expect(solo.hit).toBe(false)
  })

  it('关中旋转方向定时反转并反向驱动转盘', () => {
    const s = createState(mulberry32(123))
    expect(s.dir).toBe(1)
    const angleBefore = s.angle
    step(s, 0.1)
    expect(signedAngleDiff(s.angle, angleBefore)).toBeGreaterThan(0)

    // 推进至超过本次反转倒计时。
    const waitSec = s.reverseTimer + 0.05
    const steps = Math.ceil(waitSec * 60)
    for (let i = 0; i < steps; i += 1) step(s, 1 / 60)
    expect(s.dir).toBe(-1)
    expect(s.reverseCount).toBeGreaterThanOrEqual(1)

    const angleAfterRev = s.angle
    step(s, 0.1)
    expect(signedAngleDiff(s.angle, angleAfterRev)).toBeLessThan(0)
  })

  it('预算耗尽且未达命中目标时判定失败并禁止继续放球', () => {
    const s = createState(mulberry32(199))
    s.hoops = []
    const totalBudget = s.budget
    for (let shot = 0; shot < totalBudget; shot += 1) {
      expect(s.over).toBe(false)
      expect(release(s)).toBe(true)
      let guard = 0
      while (s.ball !== null && guard < 300) {
        step(s, 1 / 60)
        guard += 1
      }
    }
    expect(s.budget).toBe(0)
    expect(s.ball).toBeNull()
    expect(s.over).toBe(true)
    expect(s.win).toBe(false)
    expect(s.phase).toBe('over')
    expect(release(s)).toBe(false)
  })

  it('命中达标晋级下一关（转速逐关递增、预算重置并奖励结余分）', () => {
    for (let i = 1; i < LEVELS.length; i += 1) {
      expect(LEVELS[i]!.omega).toBeGreaterThan(LEVELS[i - 1]!.omega)
    }

    const s = createState(mulberry32(256))
    const need = s.targetHits
    const initialBudget = s.budget
    let expectedHoopScore = 0
    for (let k = 0; k < need; k += 1) {
      const target = pickBestHoop(s)!
      // 每次仅让目标环可见于测试断言（确保直接命中该环），不干扰晋级逻辑。
      s.angle = tangentReleaseAngle(target, s.dir)
      const prevScore = s.score
      expect(release(s)).toBe(true)
      let guard = 0
      while (s.ball !== null && guard < 300) {
        step(s, 1 / 60)
        guard += 1
      }
      if (k < need - 1) {
        expectedHoopScore += s.score - prevScore
      }
    }
    expect(s.level).toBe(2)
    expect(s.omega).toBe(LEVELS[1]!.omega)
    expect(s.hits).toBe(0)
    expect(s.budget).toBe(LEVELS[1]!.budget)
    expect(s.over).toBe(false)
    expect(s.score).toBeGreaterThanOrEqual(expectedHoopScore + (initialBudget - need) * BUDGET_BONUS)
  })

  it('暂停或打开帮助面板时冻结物理模拟并阻止放球', () => {
    const s = createState(mulberry32(333))
    s.paused = true
    const a0 = s.angle
    const t0 = s.reverseTimer
    expect(release(s)).toBe(false)
    step(s, 0.5)
    expect(s.angle).toBe(a0)
    expect(s.reverseTimer).toBe(t0)

    s.paused = false
    s.helpOpen = true
    expect(release(s)).toBe(false)
    step(s, 0.5)
    expect(s.angle).toBe(a0)
    expect(s.reverseTimer).toBe(t0)
  })

  it('切线瞄准机器人三组随机种子均可打通全部 5 关（可赢性）', () => {
    const seeds = [17, 2026, 99137]
    const dt = 1 / 60
    for (let idx = 0; idx < seeds.length; idx += 1) {
      const s = createState(mulberry32(seeds[idx]!))
      let frames = 0
      while (!s.over && frames < 60 * 180) {
        if (s.ball === null) {
          const best = pickBestHoop(s)
          if (best !== null) {
            const targetAng = tangentReleaseAngle(best, s.dir)
            const err = Math.abs(signedAngleDiff(targetAng, s.angle))
            if (err <= s.omega * dt * 0.6) {
              release(s)
            }
          }
        }
        step(s, dt)
        frames += 1
      }
      expect(s.win).toBe(true)
      expect(s.over).toBe(true)
      expect(s.phase).toBe('win')
      expect(s.level).toBe(LEVEL_COUNT)
      expect(s.score).toBeGreaterThan(0)
    }
  })
})
