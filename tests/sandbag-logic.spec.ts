import { describe, expect, it } from 'vitest'
import {
  CELLS,
  CELL_X0,
  CELL_W,
  FLIGHT,
  LEVEL_COUNT,
  MAX_LIVES,
  cellCenterX,
  createState,
  dodgeFor,
  hop,
  mulberry32,
  pickAndThrow,
  readPhase,
  step,
  targetFor,
  throwGapFor,
  timeLimitFor,
  type BagState,
} from '../src/client/games/sandbag/engine.ts'

const FRAME = 1 / 60

function frames(s: BagState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 推进到沙包落地(或被砸)。 */
function waitLanded(s: BagState): void {
  let n = 0
  while (s.bag !== null && s.bag.mode === 'flying' && n < 300) {
    step(s, FRAME)
    n += 1
  }
}

describe('sandbag 丢沙包逻辑', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('createState 初始不变量', () => {
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      const s = createState(mulberry32(lv + 1), lv)
      expect(s.phase).toBe('playing')
      expect(s.cell).toBe(3)
      expect(s.lives).toBe(MAX_LIVES)
      expect(s.bag).toBe(null)
      expect(s.landedCell).toBe(-1)
      expect(s.limit).toBe(timeLimitFor(lv))
      expect(s.target).toBe(targetFor(lv))
    }
  })

  it('难度递进:扔得更勤、时限更短、小孩更会躲;目标前三关递增(末两关略回落)', () => {
   for (let i = 1; i < LEVEL_COUNT; i += 1) {
     expect(throwGapFor(i)).toBeLessThan(throwGapFor(i - 1))
     expect(timeLimitFor(i)).toBeLessThan(timeLimitFor(i - 1))
      if (i < 3) expect(targetFor(i)).toBeGreaterThan(targetFor(i - 1))
      expect(dodgeFor(i)).toBeGreaterThanOrEqual(dodgeFor(i - 1))
    }
  })

  it('hop:左右跳一格;边界与跳跃中拒绝', () => {
    const s = createState(mulberry32(3))
    expect(hop(s, 1)).toBe('ok')
    expect(s.cell).toBe(4)
    expect(s.jumpT).toBeGreaterThan(0)
    expect(hop(s, 1)).toBe('none')
    frames(s, Math.ceil(0.22 / FRAME) + 1)
    expect(s.jumpT).toBe(-1)
    // 从 4 一路往左跳到 0。
    for (let k = 0; k < 4; k += 1) {
      expect(hop(s, -1)).toBe('ok')
      frames(s, Math.ceil(0.22 / FRAME) + 1)
    }
    expect(s.cell).toBe(0)
    expect(hop(s, -1)).toBe('edge')
    expect(cellCenterX(0)).toBe(CELL_X0 + CELL_W / 2)
    expect(CELLS).toBe(8)
  })

  it('沙包飞向玩家所在格、玩家不躲:被砸扣命', () => {
    const s = createState(mulberry32(3))
    s.throwT = 0.01
    step(s, FRAME)
    expect(s.bag).not.toBe(null)
    expect(s.bag!.mode).toBe('flying')
    // 强制目标 = 玩家格。
    s.bag!.targetCell = s.cell
    waitLanded(s)
    expect(s.lives).toBe(MAX_LIVES - 1)
    expect(s.hitFlash).toBeGreaterThan(0)
    expect(s.bag).toBe(null)
  })

  it('沙包落地后停在格上;走到该格捡起扔回', () => {
    const s = createState(mulberry32(3))
    s.throwT = 0.01
    step(s, FRAME)
    s.bag!.targetCell = s.cell + 1
    waitLanded(s)
    expect(s.bag!.mode).toBe('landed')
    expect(s.landedCell).toBe(s.cell + 1)
    expect(s.lives).toBe(MAX_LIVES)
    // 不在沙包格上捡不起。
    expect(pickAndThrow(s)).toBe('nothing')
    frames(s, Math.ceil(0.22 / FRAME) + 1)
    hop(s, 1)
    frames(s, Math.ceil(0.22 / FRAME) + 1)
    expect(s.cell).toBe(s.landedCell)
    expect(pickAndThrow(s)).toBe('ok')
    expect(s.bag!.mode).toBe('returning')
    expect(s.landedCell).toBe(-1)
  })

  it('扔回命中:加分、小孩本轮休息;再命中只给 10 分', () => {
    const s = createState(mulberry32(3))
    s.landedCell = s.cell
    s.bag = { mode: 'landed', targetCell: s.cell, t: 1, x: cellCenterX(s.cell), y: 290 }
    pickAndThrow(s)
    // 强制不躲(rng 返回大值)。
    const r = s.rng
    s.rng = () => 0.99
    frames(s, Math.ceil(0.6 / FRAME) + 2)
    s.rng = r
    expect(s.score).toBe(25)
    expect(s.kid.hit).toBe(true)
    expect(s.throwFlash).toBeGreaterThan(0)
    s.landedCell = s.cell
    s.bag = { mode: 'landed', targetCell: s.cell, t: 1, x: cellCenterX(s.cell), y: 290 }
    pickAndThrow(s)
    s.rng = () => 0.99
    frames(s, Math.ceil(0.6 / FRAME) + 2)
    expect(s.score).toBe(35)
  })

  it('小孩躲开:不加分,进入躲闪动画', () => {
    const s = createState(mulberry32(3))
    s.landedCell = s.cell
    s.bag = { mode: 'landed', targetCell: s.cell, t: 1, x: cellCenterX(s.cell), y: 290 }
    pickAndThrow(s)
    s.rng = () => 0
    frames(s, Math.ceil(0.6 / FRAME) + 2)
    expect(s.score).toBe(0)
    expect(s.kid.dodgeT).toBeGreaterThan(0)
  })

  it('攒够分过关进入下一关;最后一关通关;命尽失败', () => {
    const s = createState(mulberry32(3))
    s.target = 1
    s.score = 1
    step(s, FRAME)
    expect(s.level).toBe(1)
    expect(s.target).toBe(targetFor(1))
    s.level = LEVEL_COUNT - 1
    Object.assign(s, createState(s.rng, s.level))
    s.target = 1
    s.score = 1
    step(s, FRAME)
    expect(readPhase(s)).toBe('win')
    const t = createState(mulberry32(3))
    t.lives = 1
    t.throwT = 0.01
    step(t, FRAME)
    t.bag!.targetCell = t.cell
    waitLanded(t)
    expect(readPhase(t)).toBe('over')
  })

  it('超时失败', () => {
    const s = createState(mulberry32(3))
    s.time = s.limit - 0.01
    frames(s, 2)
    expect(readPhase(s)).toBe('over')
  })

  it('人类 bot(沙包飞向自己 t>0.5 跳开、落地后走过去捡起扔回、4 帧反应)五关全通且剩 ≥1 命', () => {
    for (const seed of [7, 42, 2024, 5, 99, 1234, 8888]) {
      const s = createState(mulberry32(seed))
      let guard = 0
      let delay = -1
      while (!s.over && guard < 60 * 600) {
        guard += 1
        if (delay >= 0) {
          delay -= 1
          if (delay === 0) {
            pickAndThrow(s)
            delay = -1
          }
        }
        // 飞向自己:6 帧后跳开。
        if (s.bag !== null && s.bag.mode === 'flying' && s.bag.targetCell === s.cell && s.bag.t > 0.5 && s.jumpT < 0 && delay < 0) {
          hop(s, s.cell === 0 ? 1 : s.cell === CELLS - 1 ? -1 : s.cell < 4 ? -1 : 1)
        }
        // 落地:走向沙包格,到了就捡。
        if (s.bag !== null && s.bag.mode === 'landed' && s.jumpT < 0) {
          if (s.cell < s.landedCell) hop(s, 1)
          else if (s.cell > s.landedCell) hop(s, -1)
          else if (delay < 0) delay = 4
        }
        step(s, FRAME)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.lives, 'seed ' + seed).toBeGreaterThanOrEqual(1)
      expect(s.score, 'seed ' + seed).toBeGreaterThan(300)
      void FLIGHT
    }
  })
})
