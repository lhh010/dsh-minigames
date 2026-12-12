/**
 * 纸飞机纯逻辑单元测试:不依赖 DOM/canvas,覆盖随机确定性、抬头爬升减速、
 * 低头俯冲加速、低于阈值失速下坠、热气流抬升、回形针加分、撞障碍/落地
 * 扣投掷、达标过关与五关递增,以及三枚种子的策略 bot 全关通关可赢性。
 */
import { describe, expect, it } from 'vitest'
import {
  BEST_GLIDE_SPEED,
  CEIL_ALT,
  CLIP_SCORE,
  LEVELS,
  LEVEL_BONUS,
  STALL_RECOVER,
  STALL_SPEED,
  THROW_ALT,
  THROW_SPEED,
  WIN_BONUS,
  createState,
  mulberry32,
  step,
  thermalLift,
  type PaperPlaneState,
  type Thermal,
} from '../src/client/games/paperplane/engine.ts'

/** 贪心滑翔 bot:保持最佳滑翔速度,俯冲切入前方热气流并按预测轨迹规避障碍。 */
function botPitchInput(s: PaperPlaneState): number {
  if (s.stalled || s.v < STALL_SPEED + 24) return -1

  const lift = thermalLift(s)
  const speedX = Math.max(90, s.vx)

  // 默认俯仰维持最佳滑翔速度(超速抬头换高,偏慢低头补速)。
  let targetPitch = -0.125 + (s.v - BEST_GLIDE_SPEED) * 0.0085
  if (lift > 0) {
    if (s.y > CEIL_ALT - 95) targetPitch = -0.22
    else if (s.v > BEST_GLIDE_SPEED - 24) targetPitch = 0.08
    else targetPitch = -0.1
  } else {
    // 寻找前方最近热气流柱并俯冲切入其核心高度带。
    let nextTh: Thermal | null = null
    for (const th of s.thermals) {
      if (th.x + th.w > s.x + 15 && th.x - s.x < 360) {
        if (nextTh === null || th.x < nextTh.x) nextTh = th
      }
    }
    if (nextTh !== null) {
      const aimY = nextTh.y0 + (nextTh.y1 - nextTh.y0) * 0.5
      if (s.y > aimY + 35) {
        targetPitch = Math.min(targetPitch, -0.26)
      } else if (s.y < nextTh.y0 + 35 && s.v > STALL_SPEED + 45) {
        targetPitch = Math.max(targetPitch, 0.14)
      }
    }
  }
  if (s.y < 84 && s.v > STALL_SPEED + 35) {
    targetPitch = Math.max(targetPitch, 0.28)
  }

  // 按相对闭合速度预测前方障碍并瞄准安全通过高度。
  let bestT = Infinity
  let aimAlt: number | null = null
  for (const o of s.obstacles) {
    const relVx = Math.max(60, speedX - (o.kind === 'bird' ? o.vx : 0))
    const dx = o.x - s.x
    const lookBack = o.w / 2 + 20
    const lookAhead = o.kind === 'bird' ? 360 : 280
    if (dx < -lookBack || dx > lookAhead) continue
    const tHit = Math.max(0.05, Math.min(1.5, Math.max(0, dx) / relVx))
    const ySafe = o.h / 2 + 38
    const predY = s.y + s.vy * Math.min(0.4, tHit)
    const inBand = Math.abs(o.y - s.y) < ySafe || Math.abs(o.y - predY) < ySafe || (s.y - o.y) * (predY - o.y) <= 0
    if (!inBand || tHit >= bestT) continue
    bestT = tHit
    if (o.kind === 'desk') {
      aimAlt = Math.max(s.y, o.y + o.h / 2 + 52)
    } else if (o.kind === 'fan') {
      aimAlt = Math.min(s.y, o.y - o.h / 2 - 52)
    } else {
      const roomAbove = CEIL_ALT - 74 - o.y
      const roomBelow = o.y - 78
      const canClimb = roomAbove > 46 && (lift > 0 || s.v > STALL_SPEED + 42)
      const goOver = canClimb && (predY >= o.y - 6 || roomBelow < 52)
      aimAlt = goOver ? o.y + 52 : Math.max(68, o.y - 52)
    }
  }

  if (aimAlt !== null) {
    const desiredVy = (aimAlt - s.y) / Math.max(0.22, bestT * 0.65)
    const sinP = Math.max(-0.58, Math.min(0.58, (desiredVy - lift) / Math.max(100, s.v)))
    targetPitch = Math.asin(sinP)
  }

  return Math.max(-1, Math.min(1, (targetPitch - s.pitch) * 8))
}

/** 运行 bot 直到通关、失败或达到模拟帧上限。 */
function runBot(seed: number): PaperPlaneState {
  const s = createState(seed)
  let frames = 0
  while (s.over === null && frames < 60 * 360) {
    step(s, 1 / 60, botPitchInput(s))
    frames += 1
  }
  return s
}

describe('paperplane 纸飞机纯逻辑', () => {
  it('mulberry32 与 createState(种子/注入 rng)满足确定性与初始不变量', () => {
    const r1 = mulberry32(42)
    const r2 = mulberry32(42)
    const seq1 = Array.from({ length: 8 }, () => r1())
    const seq2 = Array.from({ length: 8 }, () => r2())
    expect(seq1).toEqual(seq2)
    expect(mulberry32(43)()).not.toBe(seq1[0])

    const sSeed = createState(108)
    const sRng = createState(mulberry32(108))
    expect(sSeed.thermals).toEqual(sRng.thermals)
    expect(sSeed.obstacles).toEqual(sRng.obstacles)
    expect(sSeed.clips).toEqual(sRng.clips)
    expect(sSeed.x).toBe(0)
    expect(sSeed.y).toBe(THROW_ALT)
    expect(sSeed.v).toBe(THROW_SPEED)
    expect(sSeed.dist).toBe(0)
    expect(sSeed.throws).toBe(LEVELS[0]!.throws)
    expect(sSeed.level).toBe(1)
    expect(sSeed.over).toBeNull()
    expect(sSeed.thermals).toHaveLength(LEVELS[0]!.thermals)
    expect(sSeed.obstacles).toHaveLength(LEVELS[0]!.birds + LEVELS[0]!.fans + LEVELS[0]!.desks)
  })

  it('同种子与同俯仰输入产生完全一致的飞行轨迹', () => {
    const replay = (): number[] => {
      const s = createState(202)
      const trace: number[] = []
      for (let i = 0; i < 180; i += 1) {
        const input = i % 40 < 20 ? -0.35 : 0.25
        step(s, 1 / 60, input)
        trace.push(Math.round(s.x * 10), Math.round(s.y * 10), Math.round(s.v * 10))
      }
      return trace
    }
    expect(replay()).toEqual(replay())
  })

  it('低头俯冲提速并损失高度', () => {
    const s = createState(11)
    s.thermals = []
    s.obstacles = []
    s.y = 260
    s.pitch = 0
    s.v = BEST_GLIDE_SPEED
    const startY = s.y
    const startV = s.v
    for (let i = 0; i < 30; i += 1) step(s, 1 / 60, -1)
    expect(s.pitch).toBeLessThan(0)
    expect(s.vy).toBeLessThan(0)
    expect(s.y).toBeLessThan(startY - 20)
    expect(s.v).toBeGreaterThan(startV + 20)
  })

  it('抬头爬升并消耗空速', () => {
    const s = createState(11)
    s.thermals = []
    s.obstacles = []
    s.y = 140
    s.pitch = 0
    s.v = 240
    const startY = s.y
    const startV = s.v
    for (let i = 0; i < 24; i += 1) step(s, 1 / 60, 1)
    expect(s.pitch).toBeGreaterThan(0)
    expect(s.vy).toBeGreaterThan(0)
    expect(s.y).toBeGreaterThan(startY + 15)
    expect(s.v).toBeLessThan(startV - 25)
  })

  it('空速跌破失速阈值时进入失速下坠,低头加速至恢复阈值脱离失速', () => {
    const s = createState(17)
    s.thermals = []
    s.obstacles = []
    s.y = 300
    s.pitch = 0.45
    s.v = STALL_SPEED + 18
    for (let i = 0; i < 30 && !s.stalled; i += 1) step(s, 1 / 60, 1)
    expect(s.stalled).toBe(true)
    expect(s.v).toBeLessThan(STALL_SPEED)

    const stallY = s.y
    for (let i = 0; i < 24; i += 1) step(s, 1 / 60, 0)
    expect(s.vy).toBeLessThan(0)
    expect(s.y).toBeLessThan(stallY - 25)

    // 压低机头俯冲加速,超过 STALL_RECOVER 后恢复可控滑翔。
    for (let i = 0; i < 90 && s.stalled; i += 1) step(s, 1 / 60, -1)
    expect(s.stalled).toBe(false)
    expect(s.v).toBeGreaterThanOrEqual(STALL_RECOVER)
  })

  it('热气流柱提供上升抬升,显著高于无气流滑翔', () => {
    const sHot = createState(23)
    sHot.obstacles = []
    sHot.thermals = [{ x: -20, w: 400, y0: 20, y1: 360, strength: 145 }]
    sHot.y = 140
    sHot.pitch = -0.12
    sHot.v = BEST_GLIDE_SPEED

    const sCalm = createState(23)
    sCalm.obstacles = []
    sCalm.thermals = []
    sCalm.y = 140
    sCalm.pitch = -0.12
    sCalm.v = BEST_GLIDE_SPEED

    expect(thermalLift(sHot)).toBe(145)
    expect(thermalLift(sCalm)).toBe(0)
    for (let i = 0; i < 45; i += 1) {
      step(sHot, 1 / 60, 0)
      step(sCalm, 1 / 60, 0)
    }
    expect(sHot.y).toBeGreaterThan(190)
    expect(sCalm.y).toBeLessThan(135)
    expect(sHot.y - sCalm.y).toBeGreaterThan(70)
  })

  it('穿过漂浮回形针收集并获得奖励分', () => {
    const s = createState(29)
    s.obstacles = []
    s.clips = [{ x: s.x + 8, y: s.y, taken: false }]
    const before = s.score
    step(s, 1 / 60, 0)
    expect(s.clips[0]!.taken).toBe(true)
    expect(s.clipsTaken).toBe(1)
    expect(s.score).toBeGreaterThanOrEqual(before + CLIP_SCORE)
  })

  it('撞障碍或落地消耗一次投掷并重掷,投掷耗尽判负 throws', () => {
    const s = createState(31)
    const startThrows = s.throws
    s.obstacles = [{ kind: 'bird', x: s.x + 2, y: s.y, w: 28, h: 14, vx: 0, baseX: s.x + 2, range: 0 }]
    step(s, 1 / 60, 0)
    expect(s.throws).toBe(startThrows - 1)
    expect(s.phase).toBe('down')
    expect(s.lastCrash).toBe('bird')
    expect(s.over).toBeNull()

    // 等待重掷倒计时结束后自动回到起点起飞。
    s.obstacles = []
    for (let i = 0; i < 60 && s.phase === 'down'; i += 1) step(s, 1 / 60, 0)
    expect(s.phase).toBe('flying')
    expect(s.x).toBeGreaterThanOrEqual(0)

    // 仅剩 1 次投掷时撞上吊扇,直接判负 throws。
    s.throws = 1
    s.obstacles = [{ kind: 'fan', x: s.x + 2, y: s.y, w: 68, h: 52, vx: 0, baseX: s.x + 2, range: 0 }]
    step(s, 1 / 60, 0)
    expect(s.throws).toBe(0)
    expect(s.over).toBe('throws')
  })

  it('飞抵目标距离过关并加分,第 5 关达标判胜 win 且 5 关难度递进', () => {
    expect(LEVELS).toHaveLength(5)
    for (let i = 1; i < LEVELS.length; i += 1) {
      const prev = LEVELS[i - 1]!
      const cur = LEVELS[i]!
      expect(cur.target).toBeGreaterThan(prev.target)
      expect(cur.birds + cur.fans + cur.desks).toBeGreaterThan(prev.birds + prev.fans + prev.desks)
      expect(cur.thermalW).toBeLessThan(prev.thermalW)
    }

    const s = createState(55)
    s.obstacles = []
    s.x = s.target - 2
    s.y = 180
    const scoreBefore = s.score
    step(s, 1 / 60, 0)
    expect(s.level).toBe(2)
    expect(s.dist).toBe(0)
    expect(s.target).toBe(LEVELS[1]!.target)
    expect(s.score).toBeGreaterThanOrEqual(scoreBefore + LEVEL_BONUS)
    expect(s.over).toBeNull()

    const sLast = createState(55, LEVELS.length)
    sLast.obstacles = []
    sLast.x = sLast.target - 2
    sLast.y = 180
    const lastBefore = sLast.score
    step(sLast, 1 / 60, 0)
    expect(sLast.over).toBe('win')
    expect(sLast.score).toBeGreaterThanOrEqual(lastBefore + LEVEL_BONUS + WIN_BONUS)
  })

  it('策略 bot(控最佳滑翔速 + 切热气流 + 避障碍)在三枚种子上通关全部 5 关', () => {
    for (const seed of [11, 202, 30007]) {
      const s = runBot(seed)
      expect(s.over).toBe('win')
      expect(s.level).toBe(LEVELS.length)
      expect(s.score).toBeGreaterThanOrEqual(LEVELS.length * LEVEL_BONUS + WIN_BONUS)
    }
  })
})
