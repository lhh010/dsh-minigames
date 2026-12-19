import { describe, expect, it } from 'vitest'
import {
  FILL_MAX,
  LEVEL_COUNT,
  MAX_LIVES,
  PINCH_COOLDOWN,
  advanceSweep,
  bandHalfFor,
  capacityFor,
  clickPleat,
  createState,
  fillRate,
  goodWindowFor,
  laySkin,
  mulberry32,
  patienceFor,
  perfectWindowFor,
  pleatCountFor,
  pleatMarker,
  quotaFor,
  readPhase,
  setFill,
  spawnOrder,
  step,
  sweepSpeedFor,
  type DumplingState,
  type PleatGrade,
} from '../src/client/games/dumpling/engine.ts'

/** 一帧的秒数（60fps）。 */
const FRAME = 1 / 60

/** 关掉订单自动补位（只测注入的订单）。 */
function sealSpawns(s: DumplingState): void {
  s.spawnTimer = 1e9
}

/** 推进 n 帧。 */
function frames(s: DumplingState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 铺皮并按住挤馅（进入挤馅阶段且开始上升）。 */
function startFill(s: DumplingState): void {
  expect(laySkin(s)).toBe(true)
  expect(setFill(s, true)).toBe('start')
}

/** 把馅量定在 fill（直接改读数后松手）。 */
function commitAt(s: DumplingState, fill: number): void {
  s.fillMeter = fill
  expect(setFill(s, false)).toBe('commit')
}

/** 逐褶点完当前饺子（光标直接摆到褶点上），直到自动上桌回到待铺皮。 */
function finishPleats(s: DumplingState): void {
  let guard = 0
  while (s.stage === 'pleat' && guard < 40) {
    frames(s, 8)
    s.sweep.t = pleatMarker(s.pleats.index, s.pleats.total)
    clickPleat(s)
    guard += 1
  }
  expect(s.stage).toBe('dough')
}

/**
 * 人类 bot：模拟有反应延迟与手抖的真人——
 * 阶段切换后先愣 3-8 帧才动作；挤馅瞄准绿区中心，松手带 ±3 帧抖动；
 * 捏褶在光标进窗后点击，落点带 ±2 帧误差，另有 8% 概率捏歪（点在窗外），
 * 随后自然恢复节奏。记录全程最小的耐心余量。
 */
function runHumanBot(seed: number): {
  phase: string
  lives: number
  score: number
  time: number
  lost: number
  minMargin: number
  grades: Record<PleatGrade, number>
} {
  const rng = mulberry32(seed ^ 0x9e3779b9)
  const s = createState(mulberry32(seed))
  const roll = (lo: number, hi: number): number => lo + Math.floor(rng() * (hi - lo + 1))
  let frame = 0
  let nextActFrame = roll(3, 8)
  let prevStage = s.stage
  let releaseFrame = -1
  let plan: { due: number, index: number } | null = null
  let minMargin = Infinity
  const grades: Record<string, number> = { perfect: 0, good: 0, miss: 0 }
  while (!s.over && s.time < 900) {
    if (s.stage !== prevStage) {
      prevStage = s.stage
      nextActFrame = frame + roll(3, 8)
      releaseFrame = -1
      plan = null
    }
    if (s.stage === 'dough') {
      if (s.orders.length > 0 && frame >= nextActFrame) laySkin(s)
    } else if (s.stage === 'fill') {
      if (!s.holding && frame >= nextActFrame && s.orders.length > 0) {
        setFill(s, true)
        let fill = 0
        const target = s.orders[0]!.target
        let n = 0
        while (fill < target && n < 600) {
          fill += fillRate(fill, s.level) * FRAME
          n += 1
        }
        releaseFrame = frame + n + roll(-3, 3)
      } else if (s.holding && frame >= releaseFrame) {
        setFill(s, false)
      }
    } else if (s.stage === 'pleat') {
      if (plan === null || plan.index !== s.pleats.index) {
        const level = s.level
        const pos = pleatMarker(s.pleats.index, s.pleats.total)
        const goodW = goodWindowFor(level)
        const aim = goodW * 0.55
        const jitter = roll(-2, 2)
        const missPlanned = rng() < 0.08
        const f0 = frame + Math.ceil(Math.max(0, s.pleats.cooldown) / FRAME)
        let due = -1
        for (let f = f0; f < frame + 600; f += 1) {
          const adv = advanceSweep(s.sweep.t, s.sweep.dir, sweepSpeedFor(level), (f - frame) * FRAME)
          const d = Math.abs(adv.t - pos)
          if (missPlanned) {
            if (d >= goodW + 0.02 && d <= goodW + 0.08) {
              due = f
              break
            }
          } else if (d <= aim) {
            due = Math.max(f + jitter, f0)
            break
          }
        }
        plan = due >= 0 ? { due, index: s.pleats.index } : null
      }
      if (plan !== null && frame >= plan.due) {
        const grade = clickPleat(s)
        if (grade === null) plan = null
        else {
          grades[grade] = (grades[grade] ?? 0) + 1
          plan = null
        }
      }
    }
    const front = s.orders[0]
    if (front !== undefined) minMargin = Math.min(minMargin, front.patience - front.waited)
    step(s, FRAME)
    frame += 1
  }
  return {
    phase: readPhase(s),
    lives: s.lives,
    score: s.score,
    time: Math.round(s.time),
    lost: s.lostOrders,
    minMargin: Math.round(minMargin * 10) / 10,
    grades,
  }
}

describe('dumpling logic', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(7)
    const b = mulberry32(7)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('挤馅缓出上升：速率随馅量衰减，按住时读数增长且增量收窄；末关黏馅高位加速', () => {
    expect(fillRate(0, 0)).toBeGreaterThan(fillRate(0.5, 0))
    expect(fillRate(0.5, 0)).toBeGreaterThan(fillRate(0.9, 0))
    expect(fillRate(0.5, 4)).toBe(fillRate(0.5, 0))
    expect(fillRate(0.9, 4)).toBeGreaterThan(fillRate(0.9, 0))
    const s = createState(mulberry32(1))
    sealSpawns(s)
    startFill(s)
    frames(s, 10)
    const first = s.fillMeter
    frames(s, 10)
    const second = s.fillMeter
    expect(first).toBeGreaterThan(0)
    expect(second).toBeGreaterThan(first)
    expect(second).toBeLessThan(FILL_MAX)
    expect(second - first).toBeLessThan(first)
  })

  it('铺皮只在待铺皮阶段有效', () => {
    const s = createState(mulberry32(1))
    sealSpawns(s)
    expect(laySkin(s)).toBe(true)
    expect(s.skin).toBe(true)
    expect(s.stage).toBe('fill')
    expect(s.fillMeter).toBe(0)
    expect(laySkin(s)).toBe(false)
    setFill(s, true)
    commitAt(s, s.orders[0]!.target)
    expect(s.stage).toBe('pleat')
    expect(laySkin(s)).toBe(false)
    s.phase = 'over'
    expect(laySkin(s)).toBe(false)
  })

  it('撑破：馅量超硬上限皮作废，回到待铺皮且可重新铺皮', () => {
    const s = createState(mulberry32(1))
    sealSpawns(s)
    startFill(s)
    s.fillMeter = 0.999
    step(s, FRAME)
    expect(s.bursts).toBe(1)
    expect(s.skin).toBe(false)
    expect(s.stage).toBe('dough')
    expect(s.fillMeter).toBe(0)
    expect(s.holding).toBe(false)
    expect(s.lives).toBe(MAX_LIVES)
    expect(s.notice).toBe('皮撑破了！重新铺皮')
    expect(laySkin(s)).toBe(true)
  })

  it('定馅准度：绿区内按距离得分，区外得 0 分但照常进入捏褶', () => {
    const s = createState(mulberry32(1))
    sealSpawns(s)
    const aimCentre = (): void => {
      spawnOrder(s)
      s.orders[0]!.target = 0.65
      s.served = 0
    }
    s.orders[0]!.target = 0.65
    startFill(s)
    commitAt(s, 0.65)
    expect(s.fillAccuracy).toBeCloseTo(1, 5)
    expect(s.stage).toBe('pleat')
    finishPleats(s)
    aimCentre()
    startFill(s)
    commitAt(s, 0.3)
    expect(s.fillAccuracy).toBe(0)
    expect(s.stage).toBe('pleat')
    finishPleats(s)
    aimCentre()
    startFill(s)
    commitAt(s, 0.95)
    expect(s.fillAccuracy).toBe(0)
    expect(s.stage).toBe('pleat')
    expect(0.65 + bandHalfFor(0)).toBeLessThan(0.95)
  })

  it('褶点三档判定：完美/不错/捏歪按距离分档，冷却期内点击无效', () => {
    const s = createState(mulberry32(1))
    sealSpawns(s)
    startFill(s)
    commitAt(s, s.orders[0]!.target)
    expect(s.pleats.total).toBe(pleatCountFor(0))
    s.sweep.t = pleatMarker(0, s.pleats.total)
    expect(clickPleat(s)).toBe('perfect')
    expect(clickPleat(s)).toBe(null)
    expect(s.pleats.cooldown).toBeCloseTo(PINCH_COOLDOWN, 5)
    frames(s, 8)
    s.sweep.t = pleatMarker(1, s.pleats.total) + (perfectWindowFor(0) + goodWindowFor(0)) / 2
    expect(clickPleat(s)).toBe('good')
   frames(s, 8)
   s.sweep.t = pleatMarker(2, s.pleats.total) + goodWindowFor(0) + 0.05
   expect(clickPleat(s)).toBe('miss')
    // 捏歪不计入完成:第 3 褶仍是下一个目标,需重新捏。
    expect(s.pleats).toMatchObject({ index: 2, perfect: 1, good: 1, miss: 1 })
    frames(s, 8)
    s.sweep.t = pleatMarker(2, s.pleats.total)
    expect(clickPleat(s)).toBe('perfect')
    expect(s.pleats.index).toBe(3)
  })

  it('捏满自动上桌：质量分计入总分、订单出队、饺子进度重置', () => {
    const s = createState(mulberry32(1))
    sealSpawns(s)
    s.orders[0]!.target = 0.65
    startFill(s)
    commitAt(s, 0.65)
    const total = s.pleats.total
    for (let i = 0; i < total; i += 1) {
      frames(s, 8)
      s.sweep.t = pleatMarker(i, total)
      expect(clickPleat(s)).toBe('perfect')
    }
    expect(s.score).toBe(100)
    expect(s.served).toBe(1)
    expect(s.orders.length).toBe(0)
    expect(s.stage).toBe('dough')
    expect(s.skin).toBe(false)
    expect(s.pleats.index).toBe(0)
    expect(s.pleats.total).toBe(0)
    expect(s.notice).toContain('上桌')
  })

  it('上桌推进队列：双订单关卡里队首出队、第二单顶上', () => {
    const s = createState(mulberry32(1))
    sealSpawns(s)
    s.level = 2
    s.orders = []
    const first = spawnOrder(s)
    const second = spawnOrder(s)
    expect(capacityFor(2)).toBe(2)
    startFill(s)
    commitAt(s, first.target)
    const total = s.pleats.total
    expect(total).toBe(pleatCountFor(2))
    for (let i = 0; i < total; i += 1) {
      frames(s, 8)
      s.sweep.t = pleatMarker(i, total)
      clickPleat(s)
    }
    expect(s.served).toBe(1)
    expect(s.orders.length).toBe(1)
    expect(s.orders[0]!.id).toBe(second.id)
    expect(first.id).toBeLessThan(second.id)
    expect(s.score).toBeGreaterThan(0)
  })

  it('耐心流失：无人上桌时订单排队变老，超时走单扣一命', () => {
    const s = createState(mulberry32(1))
    sealSpawns(s)
    s.orders[0]!.patience = 0.5
    frames(s, 10)
    expect(s.orders.length).toBe(1)
    expect(s.orders[0]!.waited).toBeGreaterThan(0.1)
    frames(s, 30)
    expect(s.orders.length).toBe(0)
    expect(s.lives).toBe(MAX_LIVES - 1)
    expect(s.lostOrders).toBe(1)
    expect(s.notice).toBe('客人等不及走了 -1 命')
    expect(readPhase(s)).toBe('playing')
  })

  it('走单三次失败', () => {
    const s = createState(mulberry32(1))
    sealSpawns(s)
    s.orders = []
    for (let i = 0; i < 3; i += 1) {
      spawnOrder(s).patience = 0.1
    }
    frames(s, 12)
    expect(s.lives).toBe(0)
    expect(s.lostOrders).toBe(3)
    expect(readPhase(s)).toBe('over')
    expect(s.over).toBe(true)
  })

  it('包满配额过关；末关配额完成即通关', () => {
    const s = createState(mulberry32(1))
    sealSpawns(s)
    s.orders[0]!.target = 0.65
    s.served = quotaFor(0) - 1
    startFill(s)
    commitAt(s, 0.65)
    const total = s.pleats.total
    for (let i = 0; i < total; i += 1) {
      frames(s, 8)
      s.sweep.t = pleatMarker(i, total)
      clickPleat(s)
    }
    expect(s.level).toBe(1)
    expect(s.served).toBe(0)
    expect(s.banner).toBe('第 2 关')
    expect(s.orders.length).toBe(1)
    expect(s.orders[0]!.pleats).toBe(pleatCountFor(1))
    const w = createState(mulberry32(2))
    sealSpawns(w)
    w.level = LEVEL_COUNT - 1
    w.orders = []
    const order = spawnOrder(w)
    w.served = quotaFor(w.level) - 1
    startFill(w)
    commitAt(w, order.target)
    const wTotal = w.pleats.total
    expect(wTotal).toBe(pleatCountFor(LEVEL_COUNT - 1))
    for (let i = 0; i < wTotal; i += 1) {
      frames(w, 8)
      w.sweep.t = pleatMarker(i, wTotal)
      clickPleat(w)
    }
    expect(readPhase(w)).toBe('win')
    expect(w.over).toBe(true)
    expect(w.orders.length).toBe(0)
  })

  it('人类 bot（阶段反应延迟 + 松手 ±3 帧 + 捏褶 ±2 帧误差 + 8% 捏歪）三种子全部通关', () => {
    const results = [11, 2024, 98765].map((seed) => runHumanBot(seed))
    for (const r of results) {
      expect(r.phase).toBe('win')
      expect(r.lives).toBeGreaterThanOrEqual(1)
      expect(r.time).toBeLessThan(600)
      expect(r.grades.perfect + r.grades.good).toBeGreaterThan(0)
    }
  })
})
