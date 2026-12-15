import { describe, expect, it } from 'vitest'
import {
  BAY0, BAY1, CAPACITY, LEVEL_COUNT, MEET_DIST, SPEED, STALL_SECONDS, START_CABINS,
  canDispatch, cabinCount, createState, dispatch, mulberry32, patienceFor, quotaFor,
  readPhase, spawnPassenger, step, waitingCabin, type GondolaState, type Station,
} from '../src/client/games/gondola/engine.ts'

/** 一帧的秒数（60fps）。 */
const FRAME = 1 / 60

/** 关掉随机到达（只测注入的乘客）。 */
function sealArrivals(s: GondolaState): void {
  s.bottomTimer = 1e9
  s.topTimer = 1e9
}

/** 推进 n 帧。 */
function frames(s: GondolaState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 直到谓词成立或帧数用尽。 */
function until(s: GondolaState, pred: () => boolean, maxFrames: number): boolean {
  for (let i = 0; i < maxFrames; i += 1) {
    if (pred()) return true
    step(s, FRAME)
  }
  return pred()
}

const MAX_LIVES_FOR_TEST = 3

/** 把一辆停靠山脚的车改停到山顶（开局全部停在山脚）。 */
function parkAtTop(c: { pos: number; waiting: Station | null }): void {
  c.pos = 1
  c.waiting = 'top'
}

interface BotResult {
  phase: string
  lives: number
  score: number
  time: number
  collisions: number
  angryLeft: number
}

/**
 * 人类 bot：每 4 帧看一次灯（约 65ms 反应），决定发车后再延迟 2-10 帧（±抖动）
 * 才执行；有 35% 概率在灯"再过一帧就绿"时抢早一帧发车，随后照常纠正。
 * 发车前不重新核对灯况（人不会撤销已做的决定）。
 */
function runHumanBot(seed: number): BotResult {
  const rng = mulberry32(seed ^ 0x9e3779b9)
  const s = createState(mulberry32(seed))
  const pending: { station: Station; due: number }[] = []
  const SCAN_EVERY = 4
  const MIN_DELAY = 2
  const MAX_DELAY = 10
  let frame = 0
  while (!s.over && s.time < 900) {
    if (frame % SCAN_EVERY === 0) {
      for (const station of ['bottom', 'top'] as Station[]) {
        if (pending.some((p) => p.station === station)) continue
        if (waitingCabin(s, station) === null || (station === 'bottom' ? s.bottomQ : s.topQ).length === 0) continue
        if (canDispatch(s, station)) {
          pending.push({ station, due: frame + MIN_DELAY + Math.floor(rng() * (MAX_DELAY - MIN_DELAY + 1)) })
        } else if (canDispatch(s, station, FRAME) && rng() < 0.35) {
          pending.push({ station, due: frame })
        }
      }
    }
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      if (pending[i]!.due > frame) continue
      dispatch(s, pending[i]!.station)
      pending.splice(i, 1)
    }
    step(s, FRAME)
    frame += 1
  }
  return {
    phase: readPhase(s), lives: s.lives, score: s.score, time: s.time,
    collisions: s.collisions, angryLeft: s.angryLeft,
  }
}

describe('gondola logic', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(7)
    const b = mulberry32(7)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('缆车行驶并到站：上行到山顶卸客、停靠、得分', () => {
    const s = createState(mulberry32(1))
    sealArrivals(s)
    spawnPassenger(s, 'bottom')
    expect(dispatch(s, 'bottom')).toBe(true)
    const c = s.cabins[0]!
    expect(c.dir).toBe(1)
    expect(c.passengers.length).toBe(1)
    const ok = until(s, () => c.waiting === 'top', 60 * 12)
    expect(ok).toBe(true)
    expect(c.pos).toBe(1)
    expect(c.passengers.length).toBe(0)
    expect(s.score).toBe(10)
    expect(s.delivered).toBe(1)
  })

  it('容量限制：5 人排队只上 4 人，剩 1 人留队', () => {
    const s = createState(mulberry32(1))
    sealArrivals(s)
    for (let i = 0; i < 5; i += 1) spawnPassenger(s, 'bottom')
    dispatch(s, 'bottom')
    expect(s.cabins[0]!.passengers.length).toBe(CAPACITY)
    expect(s.bottomQ.length).toBe(1)
    expect(s.bottomQ[0]!.id).toBe(5)
  })

  it('空队或无车时发车不做事', () => {
    const s = createState(mulberry32(1))
    sealArrivals(s)
    expect(dispatch(s, 'bottom')).toBe(false)
    spawnPassenger(s, 'bottom')
    expect(dispatch(s, 'top')).toBe(false)
    expect(dispatch(s, 'bottom')).toBe(true)
    expect(dispatch(s, 'bottom')).toBe(false)
  })

  it('两车在同一单轨段对向相遇即相撞：双方停驶', () => {
    const s = createState(mulberry32(1))
    sealArrivals(s)
    parkAtTop(s.cabins[1]!)
    spawnPassenger(s, 'top')
    dispatch(s, 'top')
    const down = s.cabins[1]!
    until(s, () => down.pos < 2 * BAY0, 600)
    expect(down.pos).toBeGreaterThan(BAY1)
    spawnPassenger(s, 'bottom')
    expect(canDispatch(s, 'bottom')).toBe(false)
    expect(dispatch(s, 'bottom')).toBe(true)
    const up = s.cabins[0]!
    const hit = until(s, () => s.collisions > 0, 600)
    expect(hit).toBe(true)
    expect(up.stall).toBe(STALL_SECONDS)
    expect(down.stall).toBeGreaterThan(0)
    expect(Math.abs(up.pos - down.pos)).toBeLessThan(MEET_DIST)
    expect((up.pos + down.pos) / 2).toBeLessThan(BAY0)
    expect(s.lives).toBe(MAX_LIVES_FOR_TEST)
  })

  it('会让段允许对向缆车错车：同时发车在段内相遇不相撞', () => {
    const s = createState(mulberry32(1))
    sealArrivals(s)
    parkAtTop(s.cabins[1]!)
    spawnPassenger(s, 'bottom')
    spawnPassenger(s, 'top')
    dispatch(s, 'bottom')
    dispatch(s, 'top')
    const up = s.cabins[0]!
    const down = s.cabins[1]!
    until(s, () => Math.abs(up.pos - down.pos) < MEET_DIST, 600)
    expect(Math.abs(up.pos - down.pos)).toBeLessThan(MEET_DIST)
    expect((up.pos + down.pos) / 2).toBeGreaterThan(BAY0)
    expect((up.pos + down.pos) / 2).toBeLessThan(BAY1)
    expect(s.collisions).toBe(0)
    const ok = until(s, () => up.waiting === 'top' && down.waiting === 'bottom', 600)
    expect(ok).toBe(true)
    expect(s.collisions).toBe(0)
    expect(s.delivered).toBe(2)
  })

  it('送达计分：每 10 + 2×关卡 分/人，关口与山顶都计', () => {
    const s = createState(mulberry32(1))
    sealArrivals(s)
    parkAtTop(s.cabins[1]!)
    spawnPassenger(s, 'bottom')
    spawnPassenger(s, 'bottom')
    spawnPassenger(s, 'top')
    dispatch(s, 'bottom')
    dispatch(s, 'top')
    until(s, () => s.delivered === 3, 1200)
    expect(s.score).toBe(30)
    expect(s.delivered).toBe(3)
  })

  it('不耐烦乘客离开扣一命', () => {
    const s = createState(mulberry32(1))
    sealArrivals(s)
    const p = spawnPassenger(s, 'bottom')
    p.patience = 0.5
    step(s, FRAME)
    expect(s.lives).toBe(3)
    frames(s, 40)
    expect(s.bottomQ.length).toBe(0)
    expect(s.angryLeft).toBe(1)
    expect(s.lives).toBe(2)
  })

  it('送满配额进入下一关；最后一关追加第 4 辆车', () => {
    const s = createState(mulberry32(1))
    sealArrivals(s)
    s.delivered = quotaFor(0) - 1
    spawnPassenger(s, 'bottom')
    dispatch(s, 'bottom')
    until(s, () => s.level === 1, 1200)
    expect(s.level).toBe(1)
    expect(s.delivered).toBe(0)
    expect(s.banner).toBe('第 2 关')
    expect(cabinCount(1)).toBe(START_CABINS)
    s.level = LEVEL_COUNT - 2
    s.delivered = quotaFor(s.level) - 1
    spawnPassenger(s, 'bottom')
    dispatch(s, 'bottom')
    until(s, () => s.level === LEVEL_COUNT - 1, 1200)
    expect(s.cabins.length).toBe(START_CABINS + 1)
    expect(s.cabins[s.cabins.length - 1]!.waiting).toBe('bottom')
  })

  it('3 人愤怒即失败；最后一关送满即通关', () => {
    const s = createState(mulberry32(1))
    sealArrivals(s)
    for (let i = 0; i < 3; i += 1) spawnPassenger(s, 'bottom').patience = 0.1
    frames(s, 10)
    expect(readPhase(s)).toBe('over')
    expect(s.over).toBe(true)
    expect(s.lives).toBe(0)
    const w = createState(mulberry32(2))
    sealArrivals(w)
    w.level = LEVEL_COUNT - 1
    w.delivered = quotaFor(w.level) - 1
    spawnPassenger(w, 'bottom')
    dispatch(w, 'bottom')
    until(w, () => w.over, 1200)
    expect(readPhase(w)).toBe('win')
  })

  it('速度与单轨：对向车已过会让段下山后，山脚绿灯亮起', () => {
    const s = createState(mulberry32(1))
    sealArrivals(s)
    parkAtTop(s.cabins[0]!)
    spawnPassenger(s, 'top')
    dispatch(s, 'top')
    const down = s.cabins[0]!
    expect(canDispatch(s, 'bottom')).toBe(true)
    until(s, () => down.pos < 2 * BAY0, 600)
    expect(canDispatch(s, 'bottom')).toBe(false)
    until(s, () => down.pos < BAY0, 600)
    expect(canDispatch(s, 'bottom')).toBe(false)
    until(s, () => down.waiting === 'bottom', 600)
    expect(canDispatch(s, 'bottom')).toBe(true)
  })

  it('人类 bot（4 帧扫视 + 2-10 帧延迟 + 35% 抢早）在 3 个种子上全部通关且剩 ≥1 命', () => {
    const results = [11, 2024, 98765].map((seed) => runHumanBot(seed))
    for (const r of results) {
      expect(r.phase).toBe('win')
      expect(r.lives).toBeGreaterThanOrEqual(1)
      expect(r.time).toBeLessThan(600)
    }
  })
})
