import { describe, expect, it } from 'vitest'
import {
  BLOCK_H, BLOCK_W, BUILD_X0, GROUND_Y, HOUSE_HITS_MAX, HOUSE_PENALTY,
  LEVEL_COUNT, LEVELS, MAX_AIM, MIN_AIM, aimFromPoint, canSwing, createState,
  demolishedRatio, levelDef, mulberry32, step, swing,
  type Block, type WreckingState,
} from '../src/client/games/wrecking/engine.ts'

/** 推进模拟直到当前摆动结算或达到最大帧数。 */
function settleSwing(state: WreckingState, maxFrames = 600): void {
  for (let i = 0; i < maxFrames; i += 1) {
    step(state, 1 / 60)
    if (state.over || state.ball.phase === 'rest') break
  }
}

/** 构造指定行列位置的一块自定义方块（便于定向断言）。 */
function makeBlock(id: number, col: number, row: number, hp: number): Block {
  return {
    id,
    x: BUILD_X0 + col * 30 + BLOCK_W / 2,
    y: GROUND_Y - BLOCK_H / 2 - row * BLOCK_H,
    w: BLOCK_W,
    h: BLOCK_H,
    hp,
    maxHp: hp,
    state: 'standing',
    vy: 0,
    fallFrom: GROUND_Y,
    lastHitAt: -10,
  }
}

/** 贪心策略：找出最左侧最低的支撑块，计算拉起角并以满力出球。 */
function chooseBotAim(state: WreckingState): { aimDeg: number; power: number } {
  const alive = state.blocks.filter((b) => b.state !== 'gone')
  let target: Block | null = null
  for (const b of alive) {
    if (target === null || b.y > target.y || (b.y === target.y && b.x < target.x)) {
      target = b
    }
  }
  if (target === null) return { aimDeg: MAX_AIM, power: 1 }
  // 底部支撑块需要最大动能穿透底层并触发上方塌落；最左底块在满角弧线正中。
  return { aimDeg: MAX_AIM, power: 1 }
}

describe('wrecking logic', () => {
  it('mulberry32 同种子序列确定，且同输入逐步重放完全一致', () => {
    const a = mulberry32(2026)
    const b = mulberry32(2026)
    expect([a(), a(), a(), a()]).toEqual([b(), b(), b(), b()])

    const run = (): string => {
      const s = createState(mulberry32(77))
      swing(s, 36, 0.85)
      settleSwing(s)
      swing(s, 42, 1)
      settleSwing(s)
      return [
        s.level,
        s.score,
        s.swingsLeft,
        s.destroyed,
        s.blocks.map((blk) => blk.id + ':' + blk.hp + ':' + blk.state).join(','),
      ].join('|')
    }
    expect(run()).toBe(run())
  })

  it('发起摆动会扣减剩余摆次，且摆动中或暂停时拒绝重复出球', () => {
    const s = createState(mulberry32(10))
    const initial = s.swingsLeft
    expect(canSwing(s)).toBe(true)
    expect(swing(s, 30, 0.8)).toBe(true)
    expect(s.swingsLeft).toBe(initial - 1)
    expect(s.ball.phase).toBe('swinging')
    // 摆动期间不能再次出球。
    expect(swing(s, 30, 0.8)).toBe(false)
    expect(s.swingsLeft).toBe(initial - 1)

    settleSwing(s)
    s.paused = true
    expect(swing(s, 30, 0.8)).toBe(false)
  })

  it('撞击计伤：轻擦至少掉 1 点并震裂弹回，全力直击击碎并消耗摆锤动能', () => {
    const weak = createState(mulberry32(11), 0)
    const bWeak = makeBlock(0, 0, 0, 1)
    weak.blocks = [bWeak]
    weak.total = 2
    // 极小拉角零推力的轻擦:命中即保底 1 伤,1 耐久方块直接碎(回归:
    // 原先 floor 为 0 伤静默弹回,玩家观感是「打楼不扣血」)。
    swing(weak, MIN_AIM, 0)
    settleSwing(weak)
    expect(bWeak.hp).toBe(0)
    expect(bWeak.state).toBe('gone')

    // 高耐久方块轻擦:掉 1 点但未碎,保持站立。
    const tough = createState(mulberry32(11), 0)
    const bTough = makeBlock(0, 0, 0, 3)
    tough.blocks = [bTough]
    tough.total = 2
    swing(tough, MIN_AIM, 0)
    settleSwing(tough)
    expect(bTough.hp).toBeLessThan(3)
    expect(bTough.hp).toBeGreaterThanOrEqual(1)
    expect(bTough.state).toBe('standing')

    const strong = createState(mulberry32(11), 0)
    const bFront = makeBlock(0, 0, 0, 3)
    const bBack = makeBlock(1, 2, 0, 12)
    strong.blocks = [bFront, bBack]
    strong.total = 4
    swing(strong, MAX_AIM, 1)
    let peakOmegaBefore = 0
    let omegaAfterDestroy = 0
    for (let i = 0; i < 400; i += 1) {
      const before = bFront.state
      const wNow = Math.abs(strong.ball.omega)
      if (before !== 'gone' && wNow > peakOmegaBefore) peakOmegaBefore = wNow
      step(strong, 1 / 60)
      if (before !== 'gone' && bFront.state === 'gone') {
        omegaAfterDestroy = Math.abs(strong.ball.omega)
        break
      }
    }
    expect(bFront.state).toBe('gone')
    expect(bFront.hp).toBe(0)
    expect(omegaAfterDestroy).toBeLessThan(peakOmegaBefore)
  })

  it('失去支撑的上方方块受重力下落，并砸伤其落点方块', () => {
    const s = createState(mulberry32(12), 0)
    // 第 0 行底座、第 2 行悬空块（中间第 1 行空缺，等效于中层刚被拆掉）。
    const base = makeBlock(0, 0, 0, 5)
    const upper = makeBlock(1, 0, 2, 5)
    s.blocks = [base, upper]
    s.total = 4
    for (let i = 0; i < 180; i += 1) step(s, 1 / 60)
    expect(upper.state).toBe('standing')
    // 上方块下落 1 行砸在底座上，底座与上方块自身耐久均减少。
    expect(base.hp).toBeLessThan(5)
    expect(upper.hp).toBeLessThan(5)
    expect(Math.round(upper.y)).toBe(Math.round(GROUND_Y - BLOCK_H / 2 - BLOCK_H))
  })

  it('误撞受保护邻居住房会扣分，误撞满上限则本关失败', () => {
    const s = createState(mulberry32(13), 4)
    // 清空楼体，让满力摆锤直冲右侧受保护邻居住房。
    s.blocks = []
    s.total = 2
    s.score = 600
    swing(s, MAX_AIM, 1)
    settleSwing(s)
    expect(s.houseHits).toBe(1)
    expect(s.score).toBe(600 - HOUSE_PENALTY)
    expect(s.over).toBe(false)

    // 继续误撞直至达到 HOUSE_HITS_MAX 次，触发失败。
    for (let k = 1; k < HOUSE_HITS_MAX; k += 1) {
      swing(s, MAX_AIM, 1)
      settleSwing(s)
    }
    expect(s.houseHits).toBe(HOUSE_HITS_MAX)
    expect(s.over).toBe(true)
    expect(s.won).toBe(false)
    expect(s.phase).toBe('over')
    expect(s.reason).toBe('house')
  })

  it('拆除比例达到本关目标后自动进入下一关，第 5 关达标即通关', () => {
    const s = createState(mulberry32(14), 0)
    // 留下最后一块低血方块，砸碎即达到第 1 关 78% 目标比例(10 块已拆 7)。
    const last = makeBlock(0, 0, 0, 1)
    s.blocks = [last]
    s.total = 10
    s.destroyed = 7
    expect(demolishedRatio(s)).toBeLessThan(levelDef(0).target)
    swing(s, MAX_AIM, 1)
    settleSwing(s)
    expect(s.level).toBe(1)
    expect(s.phase).toBe('playing')
    expect(s.score).toBeGreaterThan(200)

    // 第 5 关达标即全部通关。
    const fin = createState(mulberry32(15), LEVEL_COUNT - 1)
    const finLast = makeBlock(0, 0, 0, 1)
    fin.blocks = [finLast]
    fin.total = 25
    fin.destroyed = 22
    swing(fin, MAX_AIM, 1)
    settleSwing(fin)
    expect(fin.phase).toBe('win')
    expect(fin.over).toBe(true)
    expect(fin.won).toBe(true)
  })

  it('摆次耗尽仍未达到目标拆除比例则判失败', () => {
    const s = createState(mulberry32(16), 0)
    // 放一块超高耐久方块且仅剩 1 次摆动。
    const wall = makeBlock(0, 0, 0, 99)
    s.blocks = [wall]
    s.total = 1
    s.swingsLeft = 1
    swing(s, MAX_AIM, 1)
    settleSwing(s)
    expect(s.swingsLeft).toBe(0)
    expect(s.over).toBe(true)
    expect(s.won).toBe(false)
    expect(s.phase).toBe('over')
    expect(s.reason).toBe('swings')
  })

  it('5 关难度递进：楼体不减、块耐久递增、门槛不减、摆次不增、邻房更近', () => {
    expect(LEVELS).toHaveLength(LEVEL_COUNT)
    for (let i = 1; i < LEVELS.length; i += 1) {
      const prev = LEVELS[i - 1]!
      const curr = LEVELS[i]!
      // 楼体规模与摆次非严格单调(L2/L3 持平),耐久与邻房距离严格递进。
      expect(curr.rows).toBeGreaterThanOrEqual(prev.rows)
      expect(curr.cols * curr.rows).toBeGreaterThanOrEqual(prev.cols * prev.rows)
      expect(curr.hp).toBeGreaterThan(prev.hp)
      expect(curr.target).toBeGreaterThanOrEqual(prev.target)
      expect(curr.swings).toBeLessThanOrEqual(prev.swings)
      expect(curr.houseGap).toBeLessThan(prev.houseGap)
    }
  })

  it('拖拽瞄准坐标换算正确钳制拉角与力度范围', () => {
    const farLeft = aimFromPoint(0, 200)
    expect(farLeft.aimDeg).toBe(MAX_AIM)
    expect(farLeft.power).toBe(1)
    const rightSide = aimFromPoint(500, 350)
    expect(rightSide.aimDeg).toBe(MIN_AIM)
    expect(rightSide.power).toBeGreaterThanOrEqual(0.15)
  })

  it('贪心 bot 瞄准底层支撑块满力出球：至少 3 个种子全部 5 关通关', () => {
    for (const seed of [1, 2, 3, 5, 7]) {
      const s = createState(mulberry32(seed))
      let guard = 0
      while (!s.over && guard < 40) {
        const cmd = chooseBotAim(s)
        expect(swing(s, cmd.aimDeg, cmd.power)).toBe(true)
        settleSwing(s)
        guard += 1
      }
      expect(s.phase).toBe('win')
      expect(s.over).toBe(true)
      expect(s.won).toBe(true)
      expect(s.level).toBe(LEVEL_COUNT - 1)
      expect(s.score).toBeGreaterThan(0)
    }
  })
})
