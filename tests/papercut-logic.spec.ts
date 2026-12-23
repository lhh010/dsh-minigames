import { describe, expect, it } from 'vitest'
import {
  FOLD_X,
  LEVEL_COUNT,
  MAX_MISSES,
  PAPER,
  buildPath,
  createState,
  gradeFor,
  mulberry32,
  pointsFor,
  readPhase,
  startCut,
  step,
  stopCut,
  timeLimitFor,
  tolFor,
  type CutState,
  type Pt,
} from '../src/client/games/papercut/engine.ts'

const FRAME = 1 / 60

function frames(s: CutState, n: number, mx?: number, my?: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME, mx, my)
}

function pathStep(path: Pt[]): number {
  let d = 0
  for (let i = 1; i < path.length; i += 1) d += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y)
  return d / Math.max(1, path.length - 1)
}

describe('papercut 剪纸逻辑', () => {
  it('mulberry32 同种子序列确定;路径由 rng 确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    expect(buildPath(2, mulberry32(5))).toEqual(buildPath(2, mulberry32(5)))
  })

  it('createState 初始不变量:路径在纸上、两端在折线、点数正确', () => {
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      const s = createState(mulberry32(lv + 1), lv)
      expect(s.phase).toBe('playing')
      expect(s.path).toHaveLength(pointsFor(lv) + 1)
      expect(s.idx).toBe(0)
      expect(s.cutting).toBe(false)
      expect(s.misses).toBe(0)
      expect(s.limit).toBe(timeLimitFor(lv))
      expect(s.path[0]!.x).toBeCloseTo(FOLD_X, 3)
      expect(s.path[s.path.length - 1]!.x).toBeCloseTo(FOLD_X, 3)
      for (const p of s.path) {
        expect(p.x).toBeLessThanOrEqual(FOLD_X + 0.01)
        expect(p.x).toBeGreaterThanOrEqual(PAPER.x - 1)
        expect(p.y).toBeGreaterThanOrEqual(PAPER.y)
        expect(p.y).toBeLessThanOrEqual(PAPER.y + PAPER.h)
      }
    }
  })

  it('难度递进:点更多、容差更窄、时限更短', () => {
    for (let i = 1; i < LEVEL_COUNT; i += 1) {
      expect(pointsFor(i)).toBeGreaterThan(pointsFor(i - 1))
      expect(tolFor(i)).toBeLessThan(tolFor(i - 1))
      expect(timeLimitFor(i)).toBeLessThan(timeLimitFor(i - 1))
    }
  })

  it('开始剪:剪刀在起点附近才能开始;太远提示', () => {
    const s = createState(mulberry32(3))
    expect(startCut(s, 10, 10)).toBe('far')
    expect(s.cutting).toBe(false)
    expect(startCut(s, s.path[0]!.x - 3, s.path[0]!.y + 3)).toBe('ok')
    expect(s.cutting).toBe(true)
  })

  it('沿路径移动推进下标并计分;一次可推进多个点', () => {
    const s = createState(mulberry32(3))
    startCut(s, s.path[0]!.x, s.path[0]!.y)
    step(s, FRAME, s.path[1]!.x, s.path[1]!.y)
    step(s, FRAME, s.path[4]!.x, s.path[4]!.y)
    expect(s.idx).toBeGreaterThanOrEqual(4)
    expect(s.score).toBe(s.idx * 3)
  })

  it('剪偏:离线太远计一次 miss 并松开;超过 MAX_MISSES 失败', () => {
    const s = createState(mulberry32(3))
    startCut(s, s.path[0]!.x, s.path[0]!.y)
    frames(s, 1, PAPER.x + 5, PAPER.y + 5)
    expect(s.misses).toBe(1)
    expect(s.cutting).toBe(false)
    expect(s.justMiss).toBeGreaterThan(0)
    for (let k = 1; k < MAX_MISSES; k += 1) {
      startCut(s, s.path[s.idx]!.x, s.path[s.idx]!.y)
      frames(s, 1, PAPER.x + 5, PAPER.y + 5)
    }
    expect(s.misses).toBe(MAX_MISSES)
    expect(readPhase(s)).toBe('over')
  })

  it('停顿 0.7 秒剪刀合上;松手停止', () => {
    const s = createState(mulberry32(3))
    startCut(s, s.path[0]!.x, s.path[0]!.y)
    frames(s, Math.ceil(0.7 / FRAME) + 2, s.path[0]!.x, s.path[0]!.y)
    expect(s.cutting).toBe(false)
    expect(s.notice).toContain('合上')
    startCut(s, s.path[0]!.x, s.path[0]!.y)
    stopCut(s)
    expect(s.cutting).toBe(false)
  })

  it('剪完过关进入下一关;最后一关通关;0 次剪偏有完美奖励', () => {
    const s = createState(mulberry32(3))
    const per = pathStep(s.path)
    startCut(s, s.path[0]!.x, s.path[0]!.y)
    let prog = 0
    let guard = 0
    while (s.level === 0 && guard < 5000) {
      prog += 200 * FRAME
      const p = s.path[Math.min(s.path.length - 1, Math.floor(prog / per))]!
      step(s, FRAME, p.x, p.y)
      guard += 1
    }
    expect(s.level).toBe(1)
    expect(s.misses).toBe(0)
    expect(s.score).toBeGreaterThanOrEqual(40 * 3 + 100 + 150)
    s.level = LEVEL_COUNT - 1
    Object.assign(s, createState(s.rng, s.level))
    const per2 = pathStep(s.path)
    startCut(s, s.path[0]!.x, s.path[0]!.y)
    prog = 0
    guard = 0
    while (s.phase === 'playing' && guard < 5000) {
      prog += 200 * FRAME
      const p = s.path[Math.min(s.path.length - 1, Math.floor(prog / per2))]!
      step(s, FRAME, p.x, p.y)
      guard += 1
    }
    expect(readPhase(s)).toBe('win')
  })

  it('超时失败;gradeFor 分级', () => {
    const s = createState(mulberry32(3))
    startCut(s, s.path[0]!.x, s.path[0]!.y)
    s.time = s.limit - 0.01
    frames(s, 2, s.path[0]!.x, s.path[0]!.y)
    expect(readPhase(s)).toBe('over')
    expect(gradeFor(0)).toBe('perfect')
    expect(gradeFor(2)).toBe('good')
    expect(gradeFor(3)).toBe('ok')
  })

  it('人类 bot(沿轨迹匀速 170-230/s、±3px 抖动、每关 25% 概率剪偏一次再回来)五关全通且剪偏 < MAX_MISSES', () => {
    for (const seed of [7, 42, 2024, 5, 99, 1234, 8888]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0x88888888)
      let guard = 0
      let prog = 0
      let per = pathStep(s.path)
      let missedThisLevel = false
      let lastLevel = 0
      startCut(s, s.path[0]!.x, s.path[0]!.y)
      while (!s.over && guard < 60 * 900) {
        guard += 1
        if (s.level !== lastLevel) {
          lastLevel = s.level
          prog = 0
          per = pathStep(s.path)
          missedThisLevel = false
          startCut(s, s.path[0]!.x, s.path[0]!.y)
          continue
        }
        const speed = 170 + rng() * 60
        prog += speed * FRAME
        const p = s.path[Math.min(s.path.length - 1, Math.floor(prog / per))]!
        const jx = (rng() - 0.5) * 6
        const jy = (rng() - 0.5) * 6
        // 剪偏:故意往远离线的方向甩一下。
        if (!missedThisLevel && s.idx > s.path.length / 3 && rng() < 0.25) {
          missedThisLevel = true
          step(s, FRAME, PAPER.x + 5, PAPER.y + 5)
          continue
        }
        if (!s.cutting) startCut(s, s.path[s.idx]!.x, s.path[s.idx]!.y)
        step(s, FRAME, p.x + jx, p.y + jy)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.misses, 'seed ' + seed).toBeLessThan(MAX_MISSES)
      expect(s.score, 'seed ' + seed).toBeGreaterThan(400)
    }
  })
})
