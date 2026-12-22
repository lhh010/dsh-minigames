import { describe, expect, it } from 'vitest'
import {
  LEVEL_COUNT,
  MAX_LIVES,
  createState,
  demoStepFor,
  input,
  makeTrick,
  mulberry32,
  movesFor,
  readPhase,
  step,
  timeLimitFor,
  tricksFor,
  type CatState,
  type Move,
} from '../src/client/games/catcradle/engine.ts'

const FRAME = 1 / 60

function frames(s: CatState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 推进到玩家操作阶段(示范结束)。 */
function waitPlay(s: CatState): void {
  let n = 0
  while (s.stage === 'demo' && n < 600) {
    step(s, FRAME)
    n += 1
  }
}

/** 按当前花式正确输入到底。 */
function playTrick(s: CatState): void {
  const trick = s.tricks[s.ti]!
  for (const m of trick.moves) input(s, m)
}

describe('catcradle 翻花绳逻辑', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('createState 初始不变量', () => {
    const s = createState(mulberry32(3))
    expect(s.phase).toBe('playing')
    expect(s.stage).toBe('demo')
    expect(s.tricks).toHaveLength(tricksFor(0))
    expect(s.lives).toBe(MAX_LIVES)
    expect(s.limit).toBe(timeLimitFor(0))
    expect(s.ti).toBe(0)
    expect(s.done).toBe(0)
  })

  it('难度递进:花式更多、更长、示范更快、时限更短', () => {
    for (let i = 1; i < LEVEL_COUNT; i += 1) {
      expect(tricksFor(i)).toBeGreaterThan(tricksFor(i - 1))
      expect(demoStepFor(i)).toBeLessThan(demoStepFor(i - 1))
      expect(timeLimitFor(i)).toBeLessThan(timeLimitFor(i - 1))
    }
    // 动作数:高关下限更高。
    expect(movesFor(4, () => 0)).toBeGreaterThanOrEqual(movesFor(0, () => 0.99))
  })

  it('花式序列:长度正确、相邻动作不重复', () => {
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      for (let k = 0; k < 20; k += 1) {
        const t = makeTrick(lv, mulberry32(k * 7 + lv), k)
        expect(t.moves.length).toBeGreaterThanOrEqual(4 + lv)
        for (let i = 1; i < t.moves.length; i += 1) expect(t.moves[i]).not.toBe(t.moves[i - 1])
      }
    }
  })

  it('示范:按 demoStepFor 节奏逐个高亮,播完进入 play', () => {
    const s = createState(mulberry32(3))
    const n = s.tricks[0]!.moves.length
    frames(s, Math.ceil(demoStepFor(0) / FRAME) + 1)
    expect(s.demoI).toBe(1)
    frames(s, Math.ceil((n - 1) * demoStepFor(0) / FRAME) + 2)
    expect(s.stage).toBe('play')
    expect(s.done).toBe(0)
  })

  it('play 阶段:按对前进计分;示范阶段输入无效', () => {
    const s = createState(mulberry32(3))
    expect(input(s, s.tricks[0]!.moves[0]!)).toBe('none')
    waitPlay(s)
    const sc = s.score
    expect(input(s, s.tricks[0]!.moves[0]!)).toBe('ok')
    expect(s.done).toBe(1)
    expect(s.score).toBe(sc + 5)
  })

  it('按错:回退到花式开头、扣一命;命尽失败', () => {
    const s = createState(mulberry32(3))
    waitPlay(s)
    const trick = s.tricks[0]!
    input(s, trick.moves[0]!)
    expect(s.done).toBe(1)
    const wrong: Move = trick.moves[0] === 'pick' ? 'drop' : 'pick'
    expect(input(s, wrong)).toBe('wrong')
    expect(s.done).toBe(0)
    expect(s.lives).toBe(MAX_LIVES - 1)
    s.lives = 1
    expect(input(s, wrong)).toBe('wrong')
    expect(s.lives).toBe(0)
    expect(readPhase(s)).toBe('over')
  })

  it('完成一个花式:进入 done 展示,之后推进到下一花式的示范', () => {
    const s = createState(mulberry32(3))
    waitPlay(s)
    const sc = s.score
    playTrick(s)
    expect(s.stage).toBe('done')
    expect(s.cleared).toBe(1)
    expect(s.score).toBeGreaterThan(sc + 20)
    frames(s, Math.ceil(1.2 / FRAME) + 2)
    expect(s.ti).toBe(1)
    expect(s.stage).toBe('demo')
  })

  it('完成本关全部花式过关进入下一关;最后一关通关', () => {
    const s = createState(mulberry32(3))
    for (let k = 0; k < s.tricks.length; k += 1) {
      waitPlay(s)
      playTrick(s)
      if (k < s.tricks.length - 1) frames(s, Math.ceil(1.2 / FRAME) + 2)
    }
    frames(s, Math.ceil(1.2 / FRAME) + 2)
    expect(s.level).toBe(1)
    expect(s.tricks).toHaveLength(tricksFor(1))
    expect(s.cleared).toBe(0)
    s.level = LEVEL_COUNT - 1
    Object.assign(s, createState(s.rng, s.level))
    for (let k = 0; k < s.tricks.length; k += 1) {
      waitPlay(s)
      playTrick(s)
      frames(s, Math.ceil(1.2 / FRAME) + 2)
    }
    expect(readPhase(s)).toBe('win')
  })

  it('超时失败', () => {
    const s = createState(mulberry32(3))
    s.stage = 'play'
    s.time = s.limit - 0.01
    frames(s, 2)
    expect(readPhase(s)).toBe('over')
  })

  it('人类 bot(等示范完再按、动作间 4-8 帧延迟、每次尝试 8% 概率在某步看错)多种子五关全通且剩 ≥1 命', () => {
    for (const seed of [7, 42, 2024, 99, 1234, 8888, 314, 2718, 161]) {
     const s = createState(mulberry32(seed))
     const rng = mulberry32(seed ^ 0x3c6ef372)
     let guard = 0
     let delay = 0
     let pending: Move | null = null
      // 错误模型按「每次尝试」掷(新花式或出错重来),而不是每个动作独立掷——
      // 否则长花式必错、出错后又在同一步反复错(死循环)。
      let willErr = false
      let errAt = -1
      let lastKey = ''
     while (!s.over && guard < 60 * 900) {
        guard += 1
        if (delay > 0) {
          delay -= 1
          step(s, FRAME)
          continue
        }
        if (pending !== null) {
          input(s, pending)
          pending = null
          step(s, FRAME)
          continue
        }
        if (s.stage !== 'play') {
          step(s, FRAME)
          continue
        }
       const trick = s.tricks[s.ti]!
        const key = s.level + ':' + s.ti + ':' + (s.done === 0 ? 'fresh' : 'go')
        if (key !== lastKey) {
          lastKey = key
          willErr = rng() < 0.08
          errAt = 1 + Math.floor(rng() * Math.max(1, trick.moves.length - 1))
        }
       const correct = trick.moves[s.done]!
        const m: Move = willErr && s.done === errAt ? (correct === 'pick' ? 'drop' : 'pick') : correct
        pending = m
        delay = 4 + Math.floor(rng() * 5)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.lives, 'seed ' + seed).toBeGreaterThanOrEqual(1)
      expect(s.score, 'seed ' + seed).toBeGreaterThan(500)
    }
  })
})
