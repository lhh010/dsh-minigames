import { describe, expect, it } from 'vitest'
import {
  BASE_RING_R, CX, CY, SMOOTH_RATIO, FULL_BOOST, MAX_OMEGA, MAX_STAMINA, PULSE_PERIOD, ROUND_COUNT, TOP_R, WEAK_BOOST,
  WINDOW_END, WINDOW_START, collideForTest, createState, levelFor, mulberry32, onRough, readPhase,
  step, steer, whip, windowOpen, type SpinningTopState,
} from '../src/client/games/spinningtop/engine.ts'

/** 一帧的秒数（60fps）。 */
const FRAME = 1 / 60

/** 推进 n 帧。 */
function frames(s: SpinningTopState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 把节奏相位直接设到窗口内 / 窗口外。 */
function setPulse(s: SpinningTopState, t: number): void {
  s.pulseT = t
}

/** 把两枚陀螺摆成已接触的几何：玩家在左、AI 在右，重叠 1px 保证相碰。 */
function parkFacing(s: SpinningTopState, gapPx: number): void {
  s.player.x = 300
  s.player.y = 214
  s.player.vx = 0
  s.player.vy = 0
  s.ai.x = 300 + TOP_R * 2 + gapPx
  s.ai.y = 214
  s.ai.vx = 0
  s.ai.vy = 0
  s.hitCd = 0
  s.aiWhipTimer = 1e9
}

interface BotResult {
  phase: string
  lives: number
  score: number
  time: number
  round: number
  playerOmega: number
  collisionsWon: number
}

/**
 * 人类 bot：每 4 帧更新一次瞄准点（AI 位置 ±5px 误差，期间保持旧目标 =
 * 4 帧反应延迟；滑进粗糙带时先绕回中心而不是撞墙）；每 2 帧看一眼节奏表，看到窗口内才决定抽鞭，但执行时刻
 * 带 ±3 帧抖动（可能落到窗口外变成弱加成）；一个周期内只抽一鞭。
 */
function runHumanBot(seed: number): BotResult {
  const rng = mulberry32(seed ^ 0x9e3779b9)
  const s = createState(mulberry32(seed))
  const aim = { x: s.ai.x, y: s.ai.y }
  let pending: number | null = null
  let armed = true
  let lastOmega = s.player.omega
  let frame = 0
  while (!s.over && s.time < 400) {
    if (frame % 4 === 0) {
      // 人看见自己滑进粗糙带会先绕回中心，再追击。
      const rough = Math.hypot(s.player.x - CX, s.player.y - CY) > s.ringR * SMOOTH_RATIO
      aim.x = (rough ? CX : s.ai.x) + (rng() - 0.5) * 10
      aim.y = (rough ? CY : s.ai.y) + (rng() - 0.5) * 10
    }
    if (frame % 2 === 0) {
      if (armed && pending === null && windowOpen(s)) {
        pending = frame + Math.round((rng() - 0.5) * 6)
        armed = false
      } else if (!armed && pending === null && s.pulseT > WINDOW_END) {
        armed = true
      }
    }
    if (pending !== null && frame >= pending) {
      whip(s)
      pending = null
    }
    steer(s, aim.x - s.player.x, aim.y - s.player.y)
    step(s, FRAME)
    if (s.falling === null) lastOmega = s.player.omega
    frame += 1
  }
  return {
    phase: readPhase(s), lives: s.lives, score: s.score, time: s.time, round: s.round,
    playerOmega: Math.round(lastOmega), collisionsWon: s.collisionsWon,
  }
}

describe('spinningtop logic', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(7)
    const b = mulberry32(7)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('ω 每步衰减（光滑区）', () => {
    const s = createState(mulberry32(1))
    const before = s.player.omega
    frames(s, 30)
    expect(s.player.omega).toBeLessThan(before)
    expect(s.player.omega).toBeGreaterThan(0)
  })

  it('粗糙外圈衰减更快', () => {
    const a = createState(mulberry32(1))
    const b = createState(mulberry32(1))
    b.player.x = 320 + b.ringR - TOP_R - 1
    expect(onRough(b, b.player)).toBe(true)
    expect(onRough(a, a.player)).toBe(false)
    const oa = a.player.omega
    const ob = b.player.omega
    frames(a, 30)
    frames(b, 30)
    expect(oa - a.player.omega).toBeGreaterThan(0)
    expect(ob - b.player.omega).toBeGreaterThan((oa - a.player.omega) * 2.5)
  })

  it('窗口内抽鞭满加成、不耗体力且 ω 封顶；窗口外弱加成并耗体力', () => {
    const s = createState(mulberry32(1))
    setPulse(s, (WINDOW_START + WINDOW_END) / 2)
    expect(windowOpen(s)).toBe(true)
    const o0 = s.player.omega
    expect(whip(s)).toBe('full')
    expect(s.player.omega).toBeCloseTo(o0 + FULL_BOOST, 5)
    expect(s.player.stamina).toBe(MAX_STAMINA)
    s.player.omega = MAX_OMEGA - 10
    whip(s)
    expect(s.player.omega).toBe(MAX_OMEGA)
    s.player.omega = o0
    setPulse(s, 0.1)
    expect(windowOpen(s)).toBe(false)
    const o1 = s.player.omega
    expect(whip(s)).toBe('weak')
    expect(s.player.omega).toBeCloseTo(o1 + WEAK_BOOST, 5)
    expect(s.player.stamina).toBe(MAX_STAMINA - 1)
  })

  it('体力不足时窗口外抽鞭无加成；体力随时间回复并封顶', () => {
    const s = createState(mulberry32(1))
    s.player.stamina = 0
    setPulse(s, 0.1)
    const o = s.player.omega
    expect(whip(s)).toBe('none')
    expect(s.player.omega).toBe(o)
    frames(s, 60)
    expect(s.player.stamina).toBeGreaterThan(0.39)
    expect(s.player.stamina).toBeLessThan(0.41)
    s.player.stamina = MAX_STAMINA - 0.01
    frames(s, 120)
    expect(s.player.stamina).toBe(MAX_STAMINA)
  })

  it('相碰：ω 低者被撞开并失去 ω，ω 高者夺得 ω；冷却期内不重复结算', () => {
    const s = createState(mulberry32(1))
    parkFacing(s, -1)
    s.player.omega = 1500
    s.ai.omega = 900
    const pvx = s.player.vx
    expect(collideForTest(s)).toBe(true)
    step(s, FRAME)
    expect(Math.hypot(s.ai.x - s.player.x, s.ai.y - s.player.y)).toBeGreaterThanOrEqual(TOP_R * 2 - 0.01)
    expect(s.ai.vx).toBeGreaterThan(60)
    expect(s.player.vx).toBeLessThan(pvx)
    expect(s.ai.omega).toBeLessThan(900)
    expect(s.player.omega).toBeGreaterThan(1500)
    expect(s.collisionsWon).toBe(1)
    const hits = s.collisionsWon
    step(s, FRAME)
    expect(s.collisionsWon).toBe(hits)
  })

  it('相碰：AI ω 更高时玩家被撞开', () => {
    const s = createState(mulberry32(1))
    parkFacing(s, -1)
    s.player.omega = 800
    s.ai.omega = 1400
    step(s, FRAME)
    expect(s.player.vx).toBeLessThan(-30)
    expect(s.player.omega).toBeLessThan(800)
    expect(s.ai.omega).toBeGreaterThan(1400)
    expect(s.collisionsWon).toBe(0)
  })

  it('玩家 ω 归零倒下并输掉回合；命扣光即失败', () => {
    const s = createState(mulberry32(1))
    s.lives = 1
    s.player.omega = 0.5
    step(s, FRAME)
    expect(s.falling).toBe('player')
    frames(s, 60)
    expect(readPhase(s)).toBe('over')
    expect(s.over).toBe(true)
    expect(s.lives).toBe(0)
  })

  it('AI 被推入粗糙带衰减加速；AI ω 归零则回合推进，场地缩小', () => {
    const s = createState(mulberry32(1))
    s.ai.x = 320 + s.ringR - TOP_R - 1
    s.ai.vx = 0
    s.aiWhipTimer = 1e9
    expect(onRough(s, s.ai)).toBe(true)
    const o = s.ai.omega
    frames(s, 30)
    expect(o - s.ai.omega).toBeGreaterThan(70)
    expect(BASE_RING_R).toBe(170)
    s.ai.omega = 0.5
    s.player.x = 320
    s.player.y = 214 - 100
    step(s, FRAME)
    expect(s.falling).toBe('ai')
    frames(s, 60)
    expect(s.round).toBe(1)
    expect(s.ringR).toBe(levelFor(1).ringR)
    expect(s.ringR).toBeLessThan(BASE_RING_R)
    expect(s.score).toBe(100)
    expect(readPhase(s)).toBe('playing')
  })

  it('最后一回合获胜即通关', () => {
    const s = createState(mulberry32(1))
    s.round = ROUND_COUNT - 1
    s.level = levelFor(s.round)
    s.ringR = s.level.ringR
    s.ai.omega = 0.5
    s.player.x = 320
    s.player.y = 214 - 100
    step(s, FRAME)
    frames(s, 60)
    expect(readPhase(s)).toBe('win')
    expect(s.over).toBe(true)
  })

  it('节奏窗口周期循环且宽度约 11 帧', () => {
    const s = createState(mulberry32(1))
    let open = 0
    for (let i = 0; i < 72; i += 1) {
      if (windowOpen(s)) open += 1
      step(s, FRAME)
    }
    expect(open).toBeGreaterThanOrEqual(10)
    expect(open).toBeLessThanOrEqual(12)
    expect(PULSE_PERIOD).toBe(1.2)
  })

  it('人类 bot（4 帧瞄准延迟 ±5px、抽鞭 ±3 帧抖动）在 3 个种子上赢下全部 5 回合且 ω 有余量', () => {
    const results = [11, 2024, 98765].map((seed) => runHumanBot(seed))
    for (const r of results) {
      expect(r.phase).toBe('win')
      expect(r.round).toBe(ROUND_COUNT)
      expect(r.lives).toBeGreaterThanOrEqual(0)
      expect(r.playerOmega).toBeGreaterThan(300)
      expect(r.time).toBeLessThan(300)
    }
  })
})
