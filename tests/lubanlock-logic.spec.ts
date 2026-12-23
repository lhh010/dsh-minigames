import { describe, expect, it } from 'vitest'
import {
  BARS,
  LEVEL_COUNT,
  bestMove,
  blockersOf,
  buildBars,
  canPush,
  createState,
  legalBars,
  limitFor,
  mulberry32,
  push,
  readPhase,
  step,
  useHint,
  type LockState,
} from '../src/client/games/lubanlock/engine.ts'

const FRAME = 1 / 60

function frames(s: LockState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

describe('lubanlock 鲁班锁逻辑', () => {
  it('mulberry32 同种子序列确定;木条由 rng 确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    expect(buildBars(2, mulberry32(5))).toEqual(buildBars(2, mulberry32(5)))
  })

  it('createState 初始不变量:6 根全在、第 0 步、提示满', () => {
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      const s = createState(mulberry32(lv + 1), lv)
      expect(s.bars).toHaveLength(BARS)
      expect(s.bars.every((b) => !b.out)).toBe(true)
      expect(s.bars.map((b) => b.id)).toEqual([0, 1, 2, 3, 4, 5])
      expect(s.moves).toBe(0)
      expect(s.limit).toBe(limitFor(lv))
      expect(s.phase).toBe('playing')
      // 至少有一根可推(依赖图无环有解)。
      expect(legalBars(s).length).toBeGreaterThan(0)
    }
  })

  it('依赖图无环且依赖只指向其它木条', () => {
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const bars = buildBars(lv, mulberry32(seed))
        for (const b of bars) {
          expect(b.deps.includes(b.id)).toBe(false)
          for (const d of b.deps) expect(bars[d]).toBeDefined()
        }
        // 按层推一定可解:反复推可推的直到全出。
        const st: boolean[] = new Array(BARS).fill(false)
        let guard = 0
        while (st.some((o) => !o) && guard < 20) {
          guard += 1
          for (const b of bars) if (!st[b.id]! && b.deps.every((d) => st[d])) st[b.id] = true
        }
        expect(st.every(Boolean)).toBe(true)
      }
    }
  })

  it('canPush:依赖全出才可推;blockersOf 列出未出的依赖', () => {
    const s = createState(mulberry32(3))
    const legal = legalBars(s)
    const stuck = s.bars.find((b) => !legal.includes(b.id) && b.deps.length > 0)!
    expect(canPush(s, stuck.id)).toBe(false)
    expect(blockersOf(s, stuck.id).length).toBeGreaterThan(0)
    const free = s.bars.find((b) => b.deps.length === 0)!
    expect(canPush(s, free.id)).toBe(true)
    expect(blockersOf(s, free.id)).toEqual([])
  })

  it('push:可推的推出计分;被卡的提示并计步', () => {
    const s = createState(mulberry32(3))
    const free = s.bars.find((b) => b.deps.length === 0)!
    expect(push(s, free.id)).toBe('ok')
    expect(s.bars[free.id]!.out).toBe(true)
    expect(s.pushed).toBe(1)
    expect(s.moves).toBe(1)
    expect(s.score).toBe(20)
    expect(s.justOut).toBe(free.id)
    expect(push(s, free.id)).toBe('none')
    const stuck = s.bars.find((b) => !b.out && !canPush(s, b.id))
    if (stuck !== undefined) {
      const m0 = s.moves
      expect(push(s, stuck.id)).toBe('blocked')
      expect(s.moves).toBe(m0 + 1)
      expect(s.noticeTimer).toBeGreaterThan(0)
    }
  })

 it('bestMove 返回可推的木条;全出后返回 -1', () => {
   const s = createState(mulberry32(3))
   expect(legalBars(s)).toContain(bestMove(s))
    // 在最后一关推完(过关不重建 state),全出后 bestMove 为 -1。
    s.level = LEVEL_COUNT - 1
    Object.assign(s, createState(s.rng, s.level))
    for (let guard = 0; guard < 20 && s.pushed < BARS; guard += 1) push(s, bestMove(s))
   expect(bestMove(s)).toBe(-1)
 })

  it('全部推出过关进入下一关;最后一关通关', () => {
    const s = createState(mulberry32(3))
    for (let guard = 0; guard < 20 && s.level === 0; guard += 1) push(s, bestMove(s))
    expect(s.level).toBe(1)
    expect(s.pushed).toBe(0)
    s.level = LEVEL_COUNT - 1
    Object.assign(s, createState(s.rng, s.level))
    for (let guard = 0; guard < 20 && s.phase === 'playing'; guard += 1) push(s, bestMove(s))
    expect(readPhase(s)).toBe('win')
  })

  it('步数用完失败', () => {
    const s = createState(mulberry32(3))
    // 不断推一根被卡住的。
    const stuck = s.bars.find((b) => !canPush(s, b.id) && b.deps.length > 0)!
    for (let k = 0; k < s.limit; k += 1) push(s, stuck.id)
    expect(s.moves).toBe(limitFor(0))
    expect(readPhase(s)).toBe('over')
  })

  it('提示:高亮最优下一步,消耗一次;超时消失', () => {
    const s = createState(mulberry32(3))
    expect(useHint(s)).toBe('ok')
    expect(s.hints).toBe(2)
    expect(s.hintBar).toBe(bestMove(s))
    frames(s, Math.ceil(2.5 / FRAME) + 2)
    expect(s.hintBar).toBe(-1)
    s.hints = 0
    expect(useHint(s)).toBe('none')
  })

  it('人类 bot(20% 概率先推一根被卡住的再纠正、每关用一次提示、4-8 帧延迟)五关全通且步数 ≤ 上限', () => {
    for (const seed of [7, 42, 2024, 5, 99, 1234, 8888]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0x42424242)
      let guard = 0
      let delay = 0
      let pending = -1
      let hintUsed = false
      let lastLevel = 0
      while (!s.over && guard < 60 * 300) {
        guard += 1
        if (s.level !== lastLevel) {
          lastLevel = s.level
          hintUsed = false
          continue
        }
        if (delay === 0 && pending >= 0) {
          push(s, pending)
          pending = -1
          delay = -1
        } else if (delay > 0) {
          delay -= 1
        } else if (pending < 0 && s.phase === 'playing') {
          if (!hintUsed) {
            useHint(s)
            hintUsed = true
          }
          let pick: number
          if (rng() < 0.2) {
            // 看:随便挑一根没出的(可能被卡)。
            const notOut = s.bars.filter((b) => !b.out).map((b) => b.id)
            pick = notOut[Math.floor(rng() * notOut.length)]!
          } else {
            pick = bestMove(s)
          }
          pending = pick
          delay = 4 + Math.floor(rng() * 5)
        }
        step(s, FRAME)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.score, 'seed ' + seed).toBeGreaterThan(400)
    }
  })
})
