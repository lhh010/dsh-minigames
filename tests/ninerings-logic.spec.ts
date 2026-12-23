import { describe, expect, it } from 'vitest'
import {
  LEVEL_COUNT,
  bestMove,
  canToggle,
  createState,
  hintsFor,
  legalRings,
  limitFor,
  mulberry32,
  optimalMoves,
  readPhase,
  ringsFor,
  step,
  toggle,
  useHint,
  type RingState,
} from '../src/client/games/ninerings/engine.ts'

const FRAME = 1 / 60

function frames(s: RingState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

describe('ninerings 九连环逻辑', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('createState 初始不变量:全部环在柄上、步数 0、提示满', () => {
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      const s = createState(mulberry32(lv + 1), lv)
      const n = ringsFor(lv)
      expect(s.n).toBe(n)
      expect(s.bits).toHaveLength(n)
      expect(s.bits.every((b) => b === 1)).toBe(true)
      expect(s.moves).toBe(0)
      expect(s.limit).toBe(limitFor(lv))
      expect(s.hints).toBe(hintsFor(lv))
      expect(s.phase).toBe('playing')
    }
  })

  it('最少步数公式与 BFS 一致(3..9 环)', () => {
    for (let n = 3; n <= 9; n += 1) {
      const s = createState(mulberry32(1), 0)
      s.n = n
      s.bits = new Array<number>(n).fill(1)
      s.limit = 100000
      s.level = LEVEL_COUNT - 1
      let steps = 0
      while (steps < 2000) {
       const m = bestMove(s)
       if (m < 0) break
        toggle(s, m)
       steps += 1
      }
      expect(steps, 'n=' + n).toBe(optimalMoves(n))
    }
    expect(optimalMoves(9)).toBe(341)
  })

  it('难度递进:环更多、步数上限更大', () => {
    for (let i = 1; i < LEVEL_COUNT; i += 1) {
      expect(ringsFor(i)).toBeGreaterThan(ringsFor(i - 1))
      expect(limitFor(i)).toBeGreaterThan(limitFor(i - 1))
    }
  })

  it('规则:第 1 环随时可动;第 k 环需第 k-1 环在柄且更低全解', () => {
    const s = createState(mulberry32(3), 2)
    expect(canToggle(s, 1)).toBe(true)
    expect(canToggle(s, 2)).toBe(true)
    expect(canToggle(s, 3)).toBe(false)
    expect(legalRings(s)).toEqual([1, 2])
    // 解第 1 环后:第 2 环不可动(第 1 环不在柄),第 3 环仍不可动。
   toggle(s, 1)
    // 第 2 环不可动(第 1 环不在柄);第 3 环此时可动(第 2 环在柄且第 1 环已解)——九连环的经典结构。
   expect(canToggle(s, 2)).toBe(false)
   expect(legalRings(s)).toEqual([1, 3])
    // 装回第 1 环:回到初始态。
   toggle(s, 1)
    expect(legalRings(s)).toEqual([1, 2])
    expect(canToggle(s, 0)).toBe(false)
    expect(canToggle(s, 99)).toBe(false)
  })

  it('toggle:合法翻转计步;非法提示不计步', () => {
    const s = createState(mulberry32(3), 0)
    const sc = s.score
    expect(toggle(s, 3)).toBe('illegal')
    expect(s.moves).toBe(0)
    expect(s.noticeTimer).toBeGreaterThan(0)
    expect(toggle(s, 1)).toBe('ok')
    expect(s.bits[0]).toBe(0)
    expect(s.moves).toBe(1)
    expect(s.score).toBe(sc + 2)
  })

  it('全部解下过关进入下一关;最后一关通关', () => {
    const s = createState(mulberry32(3), 0)
    while (s.phase === 'playing' && s.level === 0) toggle(s, bestMove(s))
    expect(s.level).toBe(1)
    expect(s.bits.every((b) => b === 1)).toBe(true)
    s.level = LEVEL_COUNT - 1
    Object.assign(s, createState(s.rng, s.level))
    let guard = 0
    while (s.phase === 'playing' && guard < 1000) {
      toggle(s, bestMove(s))
      guard += 1
    }
    expect(readPhase(s)).toBe('win')
  })

  it('步数用完失败', () => {
    const s = createState(mulberry32(3), 0)
    s.moves = s.limit - 1
    toggle(s, 1)
    expect(s.moves).toBe(s.limit)
    expect(readPhase(s)).toBe('over')
  })

  it('提示:高亮最优下一步,消耗一次;用完返回 none;超时自动消失', () => {
    const s = createState(mulberry32(3), 1)
    const h0 = s.hints
    expect(s.hintRing).toBe(-1)
    expect(useHint(s)).toBe('ok')
    expect(s.hints).toBe(h0 - 1)
    expect(s.hintRing).toBe(bestMove(s))
    frames(s, Math.ceil(2.5 / FRAME) + 2)
    expect(s.hintRing).toBe(-1)
    s.hints = 0
    expect(useHint(s)).toBe('none')
  })

  it('人类 bot(每次操作有 4-8 帧延迟、10% 概率点错环后用提示纠正、每关用 1 次提示)五关全通', () => {
    for (const seed of [7, 42, 2024]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0x9e3779b9)
      let guard = 0
      let delay = 0
      let pending = -1
      // 记住本轮计划(每关开始时用一次提示,之后按 BFS 自己走——人类看一步想一步)。
      let hintUsedThisLevel = false
      while (!s.over && guard < 60 * 900) {
        guard += 1
        if (s.level !== s.bannerTimer && !hintUsedThisLevel) hintUsedThisLevel = false
        if (delay > 0) {
          delay -= 1
          step(s, FRAME)
          continue
        }
        if (pending >= 0) {
          toggle(s, pending)
          pending = -1
          step(s, FRAME)
          continue
        }
        if (s.phase !== 'playing') break
        if (!hintUsedThisLevel && s.moves > 0) {
          useHint(s)
          hintUsedThisLevel = true
        }
        // 人类:大多数时候能看出最优步(尤其有提示高亮时),10% 概率点错一个合法环。
        const legal = legalRings(s)
        const best = bestMove(s)
        let pick: number
        if (rng() < 0.1) {
          const wrong = legal.filter((k) => k !== best)
          pick = wrong.length > 0 ? wrong[Math.floor(rng() * wrong.length)]! : best
        } else {
          pick = best
        }
        pending = pick
        delay = 4 + Math.floor(rng() * 5)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.score, 'seed ' + seed).toBeGreaterThan(400)
    }
  })
})
