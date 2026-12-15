import { describe, expect, it } from 'vitest'
import {
  BASE_DRAIN, FISH_STATS, LIVES, LEVELS, LEVEL_COUNT, LOWERED_SPEED, SCOOP_R, TANK,
  createState, drainEvents, moveScoop, mulberry32, readPhase, setLowered, step,
  type Fish, type GoldfishState,
} from '../src/client/games/goldfish/engine.ts'

/** 固定帧步长(60fps)。 */
const DT = 1 / 60

/** 把一条鱼摆到指定位置并停住(速度 0),便于确定性地测试网捕与逃离。 */
function placeFish(state: GoldfishState, index: number, x: number, y: number, speed = 0): Fish {
  const f = state.fish[index % state.fish.length]!
  f.x = x
  f.y = y
  f.speed = speed
  f.heading = 0
  return f
}

/** 纸网压入水中静止(或拖动)指定秒数。 */
function holdScoop(state: GoldfishState, seconds: number, moveBy = 0): void {
  const frames = Math.round(seconds / DT)
  for (let i = 0; i < frames; i += 1) {
    if (moveBy > 0) {
      const s = state.scoop
      const toRight = i % 2 === 0
      moveScoop(state, s.x + (toRight ? moveBy : -moveBy), s.y, DT)
    }
    step(state, DT)
  }
}

/** 一次拟人 bot 对局的逐关数据(供断言与调参汇报)。 */
interface BotRun {
  state: GoldfishState
  /** 每关过关瞬间的剩余秒数(下标 = 关卡 - 1)。 */
  margins: number[]
}

/**
 * 可赢性 bot:模拟真人而非逐帧完美玩家。
 * · 只看得到 1~7 帧之前的鱼位置(4 帧视觉延迟 ±3 帧抖动,每 10 帧重掷);
 * · 瞄准鱼「曾经所在」的位置,并叠加每 12~24 帧重掷一次的 ±12px 手抖;
 * · 每 12~24 帧才重新选一次目标(最近的鱼);
   · 看到鱼 30px 内才压网;看到鱼入圈后还要再握 2~4 帧才松手(反应时间);
 * · 每捞到一条鱼后发呆 8~16 帧才继续转向。
 */
function runBot(seed: number): BotRun {
  const state = createState(mulberry32(seed))
  const jr = mulberry32(seed * 7919 + 13)
  const hist: Array<Array<{ id: number, x: number, y: number, r: number }>> = []
  let targetId = -1
  let retarget = 0
  let errX = 0
  let errY = 0
  let errIn = 0
  let hold = 0
  let idle = 0
  let pendingReleaseTime: number | null = null
  let lag = 4
  const margins: number[] = []
  for (let frame = 0; frame < 60 * 420; frame += 1) {
    if (readPhase(state) !== 'playing') break
    hist.push(state.fish.map((f) => ({ id: f.id, x: f.x, y: f.y, r: f.radius })))
    if (hist.length > 16) hist.shift()
    if (frame % 10 === 0) lag = 1 + Math.floor(jr() * 7)
    const seen = hist[hist.length - 1 - lag] ?? hist[0]!
    if (idle > 0) {
      idle -= 1
    } else {
      retarget -= 1
      if (retarget <= 0 || !seen.some((s) => s.id === targetId)) {
        let best = Infinity
        for (const s of seen) {
          const d = Math.hypot(s.x - state.scoop.x, s.y - state.scoop.y)
          if (d < best) {
            best = d
            targetId = s.id
          }
        }
        retarget = 12 + Math.floor(jr() * 12)
        errIn = 0
      }
      const t = seen.find((s) => s.id === targetId)
      if (t !== undefined) {
        if (errIn <= 0) {
          errX = (jr() - 0.5) * 24
          errY = (jr() - 0.5) * 24
          errIn = 12 + Math.floor(jr() * 12)
        }
        errIn -= 1
        const d = Math.hypot(t.x - state.scoop.x, t.y - state.scoop.y)
        if (state.scoop.lowered) {
          hold += 1
          const margin = SCOOP_R - t.r - d
          if (margin >= 3 && hold >= 2 + Math.floor(jr() * 3)) {
            const timeBeforeRelease = state.time
            setLowered(state, false)
            pendingReleaseTime = timeBeforeRelease
            idle = 8 + Math.floor(jr() * 9)
            hold = 0
          }
        } else if (d <= 30) {
          setLowered(state, true)
          hold = 0
        }
        moveScoop(state, t.x + errX, t.y + errY, DT)
      }
    }
    step(state, DT)
    for (const ev of drainEvents(state)) {
      if (ev.type === 'levelup' && pendingReleaseTime !== null) margins.push(pendingReleaseTime)
    }
    pendingReleaseTime = null
  }
  return { state, margins }
}

describe('goldfish 引擎纯逻辑', () => {
  it('同种子生成完全相同的鱼群与状态', () => {
    const a = createState(mulberry32(7))
    const b = createState(mulberry32(7))
    expect(a.fish.map((f) => [f.kind, Math.round(f.x), Math.round(f.y)])).toEqual(b.fish.map((f) => [f.kind, Math.round(f.x), Math.round(f.y)]))
    expect(a.fish.length).toBeGreaterThanOrEqual(8)
    expect(a.fish.length).toBeLessThanOrEqual(14)
    expect(mulberry32(3)()).toBe(mulberry32(3)())
  })

  it('鱼自由游弋:朝向会变化且始终留在水槽内', () => {
    const state = createState(mulberry32(11))
    const before = state.fish.map((f) => f.heading)
    for (let i = 0; i < 2000; i += 1) step(state, DT)
    let changed = 0
    for (const f of state.fish) {
      expect(f.x).toBeGreaterThanOrEqual(TANK.x + f.radius - 1e-6)
      expect(f.x).toBeLessThanOrEqual(TANK.x + TANK.w - f.radius + 1e-6)
      expect(f.y).toBeGreaterThanOrEqual(TANK.y + f.radius - 1e-6)
      expect(f.y).toBeLessThanOrEqual(TANK.y + TANK.h - f.radius + 1e-6)
      if (Math.abs(f.heading - before[state.fish.indexOf(f)]!) > 0.01) changed += 1
    }
    expect(changed).toBeGreaterThan(state.fish.length / 2)
  })

  it('鱼逃离压入水中的纸网,离水时则不逃', () => {
    const state = createState(mulberry32(23))
    const s = state.scoop
    // 离水:鱼贴着网心也照常游弋,不会背向网心
    placeFish(state, 0, s.x + 40, s.y, 0)
    setLowered(state, false)
    step(state, DT)
    const raised = state.fish[0]!
    expect(Math.abs(Math.cos(raised.heading))).toBeGreaterThan(0.5)
    // 入水:60px 外的鱼转而背向网心游开,距离拉大
    setLowered(state, true)
    // 起始朝向网心(π),逃离后应转为背向网心(≈0)并拉开距离
    const f = placeFish(state, 0, s.x + 60, s.y, 60)
    f.heading = Math.PI
    let lastDist = 60
    for (let i = 0; i < 150; i += 1) {
      step(state, DT)
      lastDist = Math.hypot(f.x - s.x, f.y - s.y)
    }
    expect(Math.cos(f.heading)).toBeGreaterThan(0.5)
    expect(lastDist).toBeGreaterThan(60)
  })

  it('纸网耐久只在入水时按秒损耗,离水不损耗', () => {
    const state = createState(mulberry32(31))
    holdScoop(state, 1)
    expect(state.scoop.dur).toBe(LEVELS[0]!.dur)
    setLowered(state, true)
    holdScoop(state, 1)
    expect(state.scoop.dur).toBeCloseTo(LEVELS[0]!.dur - BASE_DRAIN, 5)
    setLowered(state, false)
    holdScoop(state, 1)
    expect(state.scoop.dur).toBeCloseTo(LEVELS[0]!.dur - BASE_DRAIN, 5)
  })

  it('入水后快速拖动比静止损耗更多,且入水移动更慢', () => {
    const still = createState(mulberry32(31))
    const fast = createState(mulberry32(31))
    setLowered(still, true)
    setLowered(fast, true)
    holdScoop(still, 1)
    holdScoop(fast, 1, 40)
    expect(fast.scoop.dur).toBeLessThan(still.scoop.dur - 1)
    expect(still.scoop.dur).toBeGreaterThan(0)
    // 速度上限:离水 560px/s,入水 200px/s
    const probe = createState(mulberry32(5))
    const startX = probe.scoop.x
    moveScoop(probe, startX + 5000, probe.scoop.y, DT)
    const raisedStep = probe.scoop.x - startX
    setLowered(probe, true)
    const loweredX = probe.scoop.x
    moveScoop(probe, loweredX + 5000, probe.scoop.y, DT)
    expect(probe.scoop.x - loweredX).toBeCloseTo(LOWERED_SPEED * DT, 6)
    expect(raisedStep).toBeGreaterThan(LOWERED_SPEED * DT * 2)
  })

  it('耐久归零:纸网破损、生命 -1、换新网;生命耗尽即结束', () => {
    const state = createState(mulberry32(41))
    state.scoop.dur = 0.5
    setLowered(state, true)
    holdScoop(state, 0.5)
    expect(state.lives).toBe(LIVES - 1)
    expect(state.scoop.dur).toBe(LEVELS[0]!.dur)
    expect(state.scoop.lowered).toBe(false)
    expect(drainEvents(state).some((e) => e.type === 'tear')).toBe(true)
    expect(readPhase(state)).toBe('playing')
    state.scoop.dur = 0.1
    setLowered(state, true)
    holdScoop(state, 0.2)
    state.scoop.dur = 0.1
    setLowered(state, true)
    holdScoop(state, 0.2)
    expect(state.lives).toBe(0)
    expect(readPhase(state)).toBe('over')
  })

  it('鱼完全入圈后提网即捞起:计分、撕裂纸网、补鱼;未入圈或未入水不捞', () => {
    const state = createState(mulberry32(53))
    const s = state.scoop
    const f = placeFish(state, 0, s.x + 5, s.y, 0)
    const kind = f.kind
    const countBefore = state.fish.length
    // 未入水时提网无效(本来就没压网),鱼不动
    setLowered(state, false)
    expect(state.caught).toBe(0)
    setLowered(state, true)
    setLowered(state, false)
    expect(state.caught).toBe(1)
    expect(state.score).toBe(FISH_STATS[kind].points)
    expect(state.scoop.dur).toBe(LEVELS[0]!.dur - FISH_STATS[kind].tear)
    expect(state.fish.length).toBe(countBefore)
    expect(state.fish.some((o) => o.id === f.id)).toBe(false)
    const ev = drainEvents(state)
    expect(ev.some((e) => e.type === 'catch' && e.points === FISH_STATS[kind].points)).toBe(true)
    // 鱼身在圈外(中心距 + 半径 > 网半径):提网不捞
    const g = placeFish(state, 1, s.x + SCOOP_R, s.y, 0)
    setLowered(state, true)
    step(state, DT)
    g.x = s.x + SCOOP_R
    g.y = s.y
    setLowered(state, false)
    expect(state.caught).toBe(1)
    expect(state.fish.some((o) => o.id === g.id)).toBe(true)
  })

  it('捞够配额即过关:进入下一关、重置配额与倒计时、鱼数符合新关', () => {
    const state = createState(mulberry32(67))
    const s = state.scoop
    const before = state.score
    const timeBefore = state.time
    for (let i = 0; i < LEVELS[0]!.quota; i += 1) {
      const f = state.fish[0]!
      f.x = s.x
      f.y = s.y
      f.speed = 0
      setLowered(state, true)
      setLowered(state, false)
    }
    expect(state.level).toBe(2)
    expect(state.caught).toBe(0)
    expect(state.quota).toBe(LEVELS[1]!.quota)
    expect(state.time).toBe(LEVELS[1]!.time)
    expect(state.fish.length).toBe(LEVELS[1]!.fishCount)
    expect(state.scoop.maxDur).toBe(LEVELS[1]!.dur)
    expect(state.score).toBeGreaterThan(before)
    expect(drainEvents(state).some((e) => e.type === 'levelup' && e.level === 1)).toBe(true)
    expect(timeBefore).toBeGreaterThan(0)
    expect(readPhase(state)).toBe('playing')
  })

  it('倒计时归零即失败;终局后不再推演', () => {
    const state = createState(mulberry32(71))
    state.time = DT / 2
    const tickBefore = state.tick
    step(state, DT)
    expect(state.time).toBe(0)
    expect(readPhase(state)).toBe('over')
    step(state, DT)
    expect(state.tick).toBe(tickBefore + 1)
    expect(state.score).toBe(0)
  })

  it('第 5 关捞够配额即通关', () => {
    const state = createState(mulberry32(83))
    state.level = LEVEL_COUNT
    state.quota = LEVELS[LEVEL_COUNT - 1]!.quota
    state.caught = state.quota - 1
    const s = state.scoop
    const f = state.fish[0]!
    f.x = s.x
    f.y = s.y
    setLowered(state, true)
    setLowered(state, false)
    expect(readPhase(state)).toBe('won')
  })

  it('拟人 bot(4 帧视觉延迟 ±3 帧抖动 + 瞄准滞后 + 手抖)在 3 个种子上通关且每关有时间剩余', () => {
    for (const seed of [1, 2, 3]) {
      const { state, margins } = runBot(seed)
      expect(readPhase(state), 'seed ' + String(seed) + ' 阶段').toBe('won')
      expect(margins.length, 'seed ' + String(seed) + ' 过关次数').toBe(LEVEL_COUNT)
      for (let i = 0; i < margins.length; i += 1) {
        expect(margins[i], 'seed ' + String(seed) + ' 第 ' + String(i + 1) + ' 关剩余时间').toBeGreaterThan(0)
      }
      expect(state.level, 'seed ' + String(seed) + ' 关卡').toBe(LEVEL_COUNT)
      expect(state.lives, 'seed ' + String(seed) + ' 剩余生命').toBeGreaterThan(0)
      expect(state.score, 'seed ' + String(seed) + ' 得分').toBeGreaterThan(0)
    }
  })
})
