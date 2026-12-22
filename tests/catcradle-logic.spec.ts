import { describe, expect, it } from 'vitest'
import {
 LEVEL_COUNT,
  MAX_LIVES,
 SHAPE_NAMES,
  chainFor,
  clockFor,
  createState,
  demoStepFor,
  input,
  makeChain,
  makeMoves,
  mulberry32,
  movesFor,
  readPhase,
  step,
  type CatState,
  type Move,
} from '../src/client/games/catcradle/engine.ts'

const FRAME = 1 / 60

function frames(s: CatState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 推进到玩家回合(AI 演示结束)。 */
function waitPlayer(s: CatState): void {
  let n = 0
  while (s.turn === 'ai' && n < 600) {
    step(s, FRAME)
    n += 1
  }
}

/** 玩家正确翻到下一形。 */
function playShape(s: CatState): void {
  const target = s.chain[s.si + 1]!
  for (const m of target.moves) input(s, m)
}

describe('catcradle 翻花绳逻辑(双人轮流)', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('createState 初始不变量:链以起手形开始,AI 先翻', () => {
    const s = createState(mulberry32(3))
    expect(s.phase).toBe('playing')
    expect(s.turn).toBe('ai')
    expect(s.chain).toHaveLength(chainFor(0))
    expect(s.chain[0]!.moves).toHaveLength(0)
    expect(s.si).toBe(0)
    expect(s.done).toBe(0)
  })

  it('花式链:起手形无动作,目标形名为该关固定名,动作相邻不重复', () => {
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      const c = makeChain(lv, mulberry32(lv + 1))
      expect(c).toHaveLength(chainFor(lv))
      expect(c[0]!.moves).toHaveLength(0)
      expect(['渔网', '埃菲尔', '星星', '皇冠', '月亮']).toContain(c[c.length - 1]!.name)
      for (const sh of c) {
        for (let i = 1; i < sh.moves.length; i += 1) expect(sh.moves[i]).not.toBe(sh.moves[i - 1])
      }
    }
    expect(SHAPE_NAMES.length).toBeGreaterThan(5)
  })

  it('难度递进:链更长、动作更多、AI 演示更快、玩家回合更短', () => {
    for (let i = 1; i < LEVEL_COUNT; i += 1) {
      expect(chainFor(i)).toBeGreaterThan(chainFor(i - 1))
      expect(demoStepFor(i)).toBeLessThan(demoStepFor(i - 1))
      expect(clockFor(i)).toBeLessThan(clockFor(i - 1))
    }
    expect(movesFor(4, () => 0)).toBeGreaterThanOrEqual(movesFor(0, () => 0.99))
    expect(makeMoves(0, mulberry32(1)).length).toBeGreaterThanOrEqual(3)
  })

  it('AI 演示:按节奏逐个高亮,播完轮到玩家并重置倒计时', () => {
    const s = createState(mulberry32(3))
    frames(s, Math.ceil(demoStepFor(0) / FRAME) + 1)
    expect(s.demoI).toBe(1)
    const n = s.chain[1]!.moves.length
    frames(s, Math.ceil((n - 1) * demoStepFor(0) / FRAME) + 2)
   expect(s.turn).toBe('player')
   expect(s.done).toBe(0)
    expect(s.clock).toBeGreaterThan(clockFor(0) - 0.1)
 })

  it('玩家回合:按对前进计分;非玩家回合输入无效', () => {
    const s = createState(mulberry32(3))
    expect(input(s, 'pick')).toBe('none')
    waitPlayer(s)
    const target = s.chain[1]!
    const sc = s.score
    expect(input(s, target.moves[0]!)).toBe('ok')
    expect(s.done).toBe(1)
    expect(s.score).toBe(sc + 5)
  })

  it('翻错:回到当前形开头并扣一机会;机会用尽绳子缠死', () => {
   const s = createState(mulberry32(3))
   waitPlayer(s)
   const first = s.chain[1]!.moves[0]!
   const wrong: Move = first === 'pick' ? 'drop' : 'pick'
   const l0 = s.lives
   expect(input(s, first)).toBe('ok')
   expect(s.done).toBe(1)
    // 相邻动作必不同:再按一次 first 必错。
    expect(input(s, first)).toBe('wrong')
   expect(s.done).toBe(0)
   expect(s.lives).toBe(l0 - 1)
   expect(readPhase(s)).toBe('playing')
   s.lives = 1
    // done 已归零,此时 moves[0] === first,按 wrong 必错。
    expect(input(s, wrong)).toBe('wrong')
   expect(readPhase(s)).toBe('over')
   expect(s.over).toBe(true)
   expect(s.notice).toContain('缠死')
 })

  it('翻完一个形的动作:翻到下一形、计分、轮到 AI', () => {
    const s = createState(mulberry32(3))
    waitPlayer(s)
    const sc = s.score
    playShape(s)
   expect(s.si).toBe(1)
   expect(s.turn).toBe('ai')
   expect(s.score).toBeGreaterThan(sc + 30)
   expect(s.notice).toContain(s.chain[1]!.name)
    // 翻出一个形回一机会(上限 MAX_LIVES)。
    expect(s.lives).toBe(MAX_LIVES)
 })

  it('翻到目标形:过关展示后进入下一关;最后一关通关', () => {
    const s = createState(mulberry32(3))
    for (let k = 0; k < s.chain.length - 1; k += 1) {
      waitPlayer(s)
      playShape(s)
    }
    expect(s.turn).toBe('cleared')
    frames(s, Math.ceil(2 / FRAME) + 2)
    expect(s.level).toBe(1)
    expect(s.chain).toHaveLength(chainFor(1))
    s.level = LEVEL_COUNT - 1
    Object.assign(s, createState(s.rng, s.level))
    for (let k = 0; k < s.chain.length - 1; k += 1) {
      waitPlayer(s)
      playShape(s)
    }
    frames(s, Math.ceil(2 / FRAME) + 2)
    expect(readPhase(s)).toBe('win')
  })

  it('玩家回合超时:绳子缠死失败', () => {
    const s = createState(mulberry32(3))
    waitPlayer(s)
    s.clock = 0.01
    frames(s, 2)
    expect(readPhase(s)).toBe('over')
    expect(s.notice).toContain('缠死')
  })

  it('人类 bot(等 AI 演示完再按、动作间 4-8 帧延迟、每次尝试 8% 概率看错一步)多种子五关全通', () => {
    for (const seed of [7, 42, 2024, 99, 1234, 8888, 314, 2718, 161]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0x3c6ef372)
      let guard = 0
      let delay = 0
      let pending: Move | null = null
      // 错误模型按「每次进入玩家回合」掷一次。
     let willErr = false
     let errAt = -1
      let lastSi = -1
      let justErrored = false
      while (!s.over && guard < 60 * 900) {
        guard += 1
        if (delay > 0) {
          delay -= 1
          step(s, FRAME)
          continue
        }
       if (pending !== null) {
          justErrored = input(s, pending) === 'wrong'
         pending = null
          step(s, FRAME)
          continue
        }
        if (s.turn !== 'player') {
          step(s, FRAME)
          continue
        }
        // 每次尝试(进入新形,或上一次输入出错了)掷一次——出错后 done 归零但仍需重掷,
        // 否则会在同一步反复错。
        const newAttempt = s.done === 0 && (justErrored || s.si !== lastSi)
       if (newAttempt) {
         willErr = rng() < 0.08
         errAt = Math.floor(rng() * s.chain[s.si + 1]!.moves.length)
       }
       lastSi = s.si
        justErrored = false
        lastSi = s.si
        const correct = s.chain[s.si + 1]!.moves[s.done]!
        const m: Move = willErr && s.done === errAt ? (correct === 'pick' ? 'drop' : 'pick') : correct
        pending = m
        delay = 4 + Math.floor(rng() * 5)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.score, 'seed ' + seed).toBeGreaterThan(400)
    }
  })
})
