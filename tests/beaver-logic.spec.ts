import { describe, expect, it } from 'vitest'
import {
  DAM, LOG_H, LEVELS, POND, SILL, SPILL_COL, crestHeight, createState, damComplete, mulberry32,
  placeLog, pondLevel, readPhase, step, targetFor, type BeaverState, type Phase,
} from '../src/client/games/beaver/engine.ts'

/** 一帧的秒数（60fps）。 */
const FRAME = 1 / 60

/** 推进 n 帧。 */
function frames(s: BeaverState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 用充足库存把坝段（除溢洪道）全部堆到堰顶上一根木头。 */
function buildDam(s: BeaverState): void {
  s.logs = 999
  for (let i = DAM[0]; i <= DAM[1]; i += 1) {
    if (i === SPILL_COL) continue
    while (s.cols[i]!.ground < s.crest + LOG_H) expect(placeLog(s, i)).toBe('ok')
  }
  s.logs = 0
}

/** 夹具：把坝前所有列（上游斜坡 + 塘区）水面钉在目标线上方（模拟持续足量来水）。 */
function pinPond(s: BeaverState, above = 4): void {
  for (let i = 0; i <= POND[1]; i += 1) {
    const c = s.cols[i]!
    c.water = Math.max(0, s.targetLine + above - c.ground)
  }
}

interface BotResult {
  phase: Phase
  score: number
  level: number
  time: number
  /** 每关过关时的剩余秒数（含漫顶扣时）。 */
  leftAtClear: number[]
}

/**
 * 人类 bot：第 24 帧才开始看场地（反应延迟），之后每 8 帧检查一次进度；
 * 决定放木头后延迟 6 帧 ± 3 帧抖动才执行，执行时有 35% 概率偏 1 列。
 * 策略：按列顺序把坝段（除溢洪道）逐列堆到堰顶上一根木头，库存不足就等。
 */
function runHumanBot(seed: number): BotResult {
  const rng = mulberry32(seed ^ 0x9e3779b9)
  const s = createState(mulberry32(seed))
  const job: { pending: { col: number; due: number; err: number } | null } = { pending: null }
  let nextCheck = 24
  let frame = 0
  const leftAtClear: number[] = []
  let prevLevel = 0
  while (readPhase(s) === 'playing' && frame < 60 * 600) {
    const timeBefore = s.time
    const cur = job.pending
    if (cur !== null && frame >= cur.due) {
      // 界面把场景内任意点击映射到最近的坝列，偏出坝段边缘的点击落在边列上。
      const col = Math.min(DAM[1], Math.max(DAM[0], cur.col + cur.err))
      placeLog(s, col)
      job.pending = null
    }
    if (frame >= nextCheck) {
      nextCheck = frame + 8
      if (job.pending === null && s.logs > 0) {
        const need = s.crest + LOG_H
        for (let i = DAM[0]; i <= DAM[1]; i += 1) {
          if (i === SPILL_COL || s.cols[i]!.ground >= need) continue
          const jitter = Math.floor(rng() * 7) - 3
          const err = rng() < 0.35 ? (rng() < 0.5 ? -1 : 1) : 0
          job.pending = { col: i, due: frame + 6 + jitter, err }
          break
        }
      }
    }
    step(s, FRAME)
    if (s.level !== prevLevel || readPhase(s) === 'win') {
      leftAtClear.push(LEVELS[prevLevel]!.limit - timeBefore)
      prevLevel = s.level
    }
    frame += 1
  }
  return { phase: readPhase(s), score: Math.floor(s.score), level: s.level, time: s.time, leftAtClear }
}

describe('beaver logic', () => {
  it('水面从高处流向低处邻列并趋平', () => {
    const s = createState(mulberry32(1))
    s.cols[10]!.water = 20
    s.cols[11]!.water = 0
    frames(s, 60)
    expect(s.cols[11]!.water).toBeGreaterThan(3)
    const s10 = s.cols[10]!.ground + s.cols[10]!.water
    const s11 = s.cols[11]!.ground + s.cols[11]!.water
    expect(Math.abs(s10 - s11)).toBeLessThan(2)
  })

  it('来水抬高最左列水深，无坝时向下游摊开', () => {
    const s = createState(mulberry32(2))
    expect(s.cols[0]!.water).toBe(0)
    step(s, FRAME)
    let landed = 0
    for (const c of s.cols) landed += c.water
    expect(landed).toBeGreaterThan(0.4)
    expect(s.cols[0]!.water + s.cols[1]!.water + s.cols[2]!.water).toBeGreaterThan(0.2)
    // 无坝时来水会沿 40 列向下游摊开:总水量与来水线性增长,上游 6 列持续
    // 累积但远小于总量(30 帧实测约 2.3 / 总 15)。
    let up30 = 0
    let tot30 = 0
    frames(s, 29)
    for (let i = 0; i < 6; i += 1) up30 += s.cols[i]!.water
    for (const c of s.cols) tot30 += c.water
    expect(up30).toBeGreaterThan(2)
    expect(up30).toBeLessThan(tot30 / 4)
    expect(s.cols[1]!.water).toBeGreaterThan(0)
    // 再过 30 帧:总量翻倍,上游继续累积。
    frames(s, 30)
    let up60 = 0
    let tot60 = 0
    for (let i = 0; i < 6; i += 1) up60 += s.cols[i]!.water
    for (const c of s.cols) tot60 += c.water
    expect(tot60).toBeGreaterThan(tot30 * 1.8)
    expect(up60).toBeGreaterThan(up30)
  })

  it('放木头抬高该列地面并扣库存；溢洪道与非法列拒绝', () => {
    const s = createState(mulberry32(3))
    const before = s.cols[23]!.ground
    const stock = s.logs
    expect(placeLog(s, 23)).toBe('ok')
    expect(s.cols[23]!.ground).toBe(before + LOG_H)
    expect(s.cols[23]!.logs).toBe(1)
    expect(s.logs).toBe(stock - 1)
    const spillGround = s.cols[SPILL_COL]!.ground
    expect(placeLog(s, SPILL_COL)).toBe('spillway')
    expect(s.cols[SPILL_COL]!.ground).toBe(spillGround)
    expect(placeLog(s, 99)).toBe('bad-col')
    expect(placeLog(s, -1)).toBe('bad-col')
    expect(placeLog(s, POND[1])).toBe('bad-col')
    s.logs = 0
    expect(placeLog(s, 24)).toBe('no-logs')
  })

  it('下游筑坝后塘水位上升并越过目标线', () => {
    const a = createState(mulberry32(4))
    const b = createState(mulberry32(4))
    buildDam(a)
    expect(damComplete(a)).toBe(true)
    let peak = 0
    let frame = 0
    while (a.level === 0 && readPhase(a) === 'playing' && frame < 3000) {
      step(a, FRAME)
      peak = Math.max(peak, pondLevel(a))
      frame += 1
    }
    for (let i = 0; i < frame; i += 1) step(b, FRAME)
    expect(a.level).toBe(1)
    expect(peak).toBeGreaterThan(targetFor(0))
    expect(peak).toBeGreaterThan(pondLevel(b) + 10)
    expect(pondLevel(b)).toBeLessThan(SILL + 4)
  })

  it('非溢洪道列漫顶：冲走顶木并扣时', () => {
    const s = createState(mulberry32(5))
    buildDam(s)
    // 夹具：第 23 列只堆到堰顶、第 22 列只堆一根（最低列免检），坝前水面高过堰顶 8。
    s.cols[23]!.logs -= 1
    s.cols[23]!.ground -= LOG_H
    s.cols[22]!.logs = 1
    s.cols[22]!.ground = SILL + LOG_H
    expect(s.cols[23]!.ground).toBe(s.crest)
    pinPond(s, 8)
    step(s, FRAME)
    expect(s.cols[23]!.logs).toBe(1)
    expect(s.cols[23]!.ground).toBe(SILL + LOG_H)
    expect(s.cols[22]!.logs).toBe(1)
    expect(s.time).toBeGreaterThan(3)
    expect(s.notice).toContain('漫顶')
  })

  it('溢洪道漫顶无害：不扣时、不改提示', () => {
    const s = createState(mulberry32(6))
    buildDam(s)
    pinPond(s, 6)
    s.cols[SPILL_COL]!.water = 10
    const notice = s.notice
    frames(s, 120)
    expect(s.time).toBeLessThan(3)
    expect(s.notice).toBe(notice)
    expect(s.cols[SPILL_COL]!.logs).toBe(0)
  })

  it('水位达标时保持计时累积，跌破目标即归零', () => {
    const s = createState(mulberry32(7))
    buildDam(s)
    for (let i = 0; i < 60; i += 1) {
      pinPond(s, 3)
      step(s, FRAME)
    }
    expect(s.hold).toBeGreaterThan(0.9)
    for (let i = POND[0]; i <= POND[1]; i += 1) s.cols[i]!.water = 0
    step(s, FRAME)
    expect(s.hold).toBe(0)
  })

  it('保持满后进入下一关；第五关保持满即胜利', () => {
    const s = createState(mulberry32(8))
    buildDam(s)
    const hold = s.holdTime
    for (let i = 0; i < Math.ceil(hold * 60) + 5; i += 1) {
      pinPond(s, 3)
      step(s, FRAME)
    }
    expect(s.level).toBe(1)
    expect(s.phase).toBe('playing')
    expect(s.time).toBeLessThan(0.2)
    expect(s.score).toBeGreaterThanOrEqual(100)
    expect(damComplete(s)).toBe(false)

    const w = createState(mulberry32(9), 4)
    buildDam(w)
    for (let i = 0; i < Math.ceil(w.holdTime * 60) + 5; i += 1) {
      pinPond(w, 3)
      step(w, FRAME)
    }
    expect(readPhase(w)).toBe('win')
  })

  it('超时失败', () => {
    const s = createState(mulberry32(10))
    s.time = s.limit - FRAME / 2
    step(s, FRAME)
    expect(readPhase(s)).toBe('over')
    expect(s.notice).toContain('超时')
  })

  for (const seed of [11, 22, 33]) {

  it('普通筑坝可蓄到坝顶:开局 12 根木头每列 2 根,水位能在时限内达目标线(回归:目标线曾为堰顶+2 而永远达不到)', () => {
    for (const seed of [7, 42, 2024]) {
      const s = createState(mulberry32(seed))
      let placed = 0
      for (let k = 0; k < 2; k += 1) {
        for (let i = DAM[0]; i <= DAM[1] && placed < 12; i += 1) {
          if (i === SPILL_COL) continue
          if (placeLog(s, i) === 'ok') placed += 1
        }
      }
      expect(placed).toBe(12)
      expect(targetFor(0)).toBe(crestHeight(0))
      let reached = -1
      for (let f = 1; f <= 60 * 110 && s.level === 0 && s.phase === 'playing'; f += 1) {
        step(s, FRAME)
        if (reached < 0 && pondLevel(s) >= s.targetLine) reached = f / 60
      }
      expect(reached, 'seed ' + seed).toBeGreaterThan(0)
      expect(reached).toBeLessThan(s.limit * 0.6)
      expect(s.level).toBe(1)
    }
  })
    it('人类 bot 种子 ' + seed + '：五关全部过关且每关剩余 >= 10 秒', () => {
      const r = runHumanBot(seed)
      expect(r.phase).toBe('win')
      expect(r.leftAtClear).toHaveLength(LEVELS.length)
      for (const left of r.leftAtClear) expect(left).toBeGreaterThanOrEqual(10)
    })
  }
})
