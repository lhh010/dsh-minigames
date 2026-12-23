import { describe, expect, it } from 'vitest'
import {
  LEVEL_COUNT,
  MAX_BREAKS,
  PLATE,
  STALL_LIMIT,
  buildPath,
  createState,
  mulberry32,
  pointsFor,
  readPhase,
  startPour,
  step,
  stopPour,
  timeLimitFor,
  tolFor,
  type Pt,
  type SugarState,
} from '../src/client/games/sugarart/engine.ts'

const FRAME = 1 / 60

function frames(s: SugarState, n: number, mx?: number, my?: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME, mx, my)
}

/** 路径相邻点平均间距。 */
function pathStep(path: Pt[]): number {
  let d = 0
  for (let i = 1; i < path.length; i += 1) d += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y)
  return d / Math.max(1, path.length - 1)
}

describe('sugarart 糖画逻辑', () => {
  it('mulberry32 同种子序列确定;路径由 rng 确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    expect(buildPath(2, mulberry32(5))).toEqual(buildPath(2, mulberry32(5)))
  })

  it('createState 初始不变量:路径在石板内、闭合、点数正确', () => {
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      const s = createState(mulberry32(lv + 1), lv)
      expect(s.phase).toBe('playing')
      expect(s.path).toHaveLength(pointsFor(lv))
      expect(s.idx).toBe(0)
      expect(s.pouring).toBe(false)
      expect(s.limit).toBe(timeLimitFor(lv))
      for (const p of s.path) {
        expect(p.x).toBeGreaterThanOrEqual(PLATE.x)
        expect(p.x).toBeLessThanOrEqual(PLATE.x + PLATE.w)
        expect(p.y).toBeGreaterThanOrEqual(PLATE.y)
        expect(p.y).toBeLessThanOrEqual(PLATE.y + PLATE.h)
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

  it('开始浇:勺子在起点附近才能开始;太远提示', () => {
    const s = createState(mulberry32(3))
    expect(startPour(s, 10, 10)).toBe('far')
    expect(s.pouring).toBe(false)
    expect(s.noticeTimer).toBeGreaterThan(0)
    expect(startPour(s, s.path[0]!.x + 5, s.path[0]!.y + 5)).toBe('ok')
    expect(s.pouring).toBe(true)
  })

  it('沿路径移动推进下标并计分;一次可推进多个点', () => {
    const s = createState(mulberry32(3))
   startPour(s, s.path[0]!.x, s.path[0]!.y)
   const sc = s.score
    // 先到第 1 点(必在容差内),再跳到第 3 点(一次推进多个)。
    step(s, FRAME, s.path[1]!.x, s.path[1]!.y)
    step(s, FRAME, s.path[3]!.x, s.path[3]!.y)
   expect(s.idx).toBeGreaterThanOrEqual(3)
    expect(s.drawn).toBe(s.idx)
    expect(s.score).toBe(sc + s.idx * 2)
    expect(s.quality).toBe(s.idx)
  })

  it('偏离轨迹:不推进;停顿超过 STALL_LIMIT 冷却断丝', () => {
    const s = createState(mulberry32(3))
    startPour(s, s.path[0]!.x, s.path[0]!.y)
    // 拿到远处:不推进。
    frames(s, 10, PLATE.x + 5, PLATE.y + 5)
    expect(s.idx).toBe(0)
    expect(s.pouring).toBe(true)
    frames(s, Math.ceil(STALL_LIMIT / FRAME) + 2, PLATE.x + 5, PLATE.y + 5)
    expect(s.pouring).toBe(false)
    expect(s.breaks).toBe(1)
    expect(s.notice).toContain('冷却')
  })

  it('松手断丝计一次;断超过 MAX_BREAKS 失败', () => {
    const s = createState(mulberry32(3))
    startPour(s, s.path[0]!.x, s.path[0]!.y)
    expect(stopPour(s)).toBe('ok')
    expect(s.breaks).toBe(1)
    for (let k = 0; k < MAX_BREAKS; k += 1) {
      startPour(s, s.path[s.idx]!.x, s.path[s.idx]!.y)
      stopPour(s)
    }
    expect(s.breaks).toBe(MAX_BREAKS + 1)
    expect(readPhase(s)).toBe('over')
  })

  it('画完且质量达标过关进入下一关;最后一关通关', () => {
    const s = createState(mulberry32(3))
    const per = pathStep(s.path)
    startPour(s, s.path[0]!.x, s.path[0]!.y)
    let prog = 0
    let guard = 0
    while (s.level === 0 && guard < 5000) {
      prog += 200 * FRAME
      const p = s.path[Math.min(s.path.length - 1, Math.floor(prog / per))]!
      step(s, FRAME, p.x, p.y)
      guard += 1
    }
    expect(s.level).toBe(1)
    expect(s.path).toHaveLength(pointsFor(1))
    s.level = LEVEL_COUNT - 1
    Object.assign(s, createState(s.rng, s.level))
    const per2 = pathStep(s.path)
    startPour(s, s.path[0]!.x, s.path[0]!.y)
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

 it('超时失败', () => {
   const s = createState(mulberry32(3))
    startPour(s, s.path[0]!.x, s.path[0]!.y)
   s.time = s.limit - 0.01
    // 停在原地不推进,时间照走(只有 pouring 时 step 才推进时间)。
    frames(s, 2, s.path[0]!.x, s.path[0]!.y)
   expect(readPhase(s)).toBe('over')
 })

  it('人类 bot(沿轨迹匀速 170-230/s、±3px 抖动、每关随机松手一次再续上)五关全通且断丝 ≤ MAX_BREAKS', () => {
    for (const seed of [7, 42, 2024, 5, 99, 1234, 8888]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0x77777777)
      let guard = 0
      let prog = 0
      let per = pathStep(s.path)
      let brokeThisLevel = false
      let lastLevel = 0
      startPour(s, s.path[0]!.x, s.path[0]!.y)
      while (!s.over && guard < 60 * 900) {
        guard += 1
        if (s.level !== lastLevel) {
          lastLevel = s.level
          prog = 0
          per = pathStep(s.path)
          brokeThisLevel = false
          startPour(s, s.path[0]!.x, s.path[0]!.y)
          continue
        }
        const speed = 170 + rng() * 60
        prog += speed * FRAME
        const p = s.path[Math.min(s.path.length - 1, Math.floor(prog / per))]!
        const jx = (rng() - 0.5) * 6
        const jy = (rng() - 0.5) * 6
        // 每关 30% 概率在半途松手一次(手抖),然后续上。
        if (!brokeThisLevel && s.idx > s.path.length / 3 && rng() < 0.3) {
          brokeThisLevel = true
          stopPour(s)
        }
        if (!s.pouring) startPour(s, s.path[s.idx]!.x, s.path[s.idx]!.y)
        step(s, FRAME, p.x + jx, p.y + jy)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.breaks, 'seed ' + seed).toBeLessThanOrEqual(MAX_BREAKS)
      expect(s.score, 'seed ' + seed).toBeGreaterThan(300)
    }
  })
})
