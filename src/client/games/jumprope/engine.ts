/**
 * 跳绳（Jump Rope）纯逻辑：双人轮流的节奏跳绳。绳子绕跳绳者旋转，
 * 角速度按关卡档位递增，最后一关为双摇挑战（转速倍增、空中过绳计
 * 双倍）。绳子扫过脚下的一瞬：人在空中算一次成功；人在地上算绊绳
 * —— 当前玩家扣一条命并换人，两名玩家生命都耗尽即结束；累计成功
 * 分达到 LEVEL_COUNT * LEVEL_GOAL 即通关。随机性全部来自注入的
 * mulberry32（开局角度/转速微抖、升关转速微抖），同种子可确定性重放。
 * ropeAngle 不取模、单调递增，过脚判定用整圈计数差，免浮点回绕。
 * 时间单位秒；y 为离地高度（向上为正，0 = 在地上）。
 */

/** 逻辑画布宽。 */
export const VIEW_W = 480
/** 逻辑画布高。 */
export const VIEW_H = 360
/** 跳绳者脚下中心 x。 */
export const PLAYER_X = 150
/** 地面 y（渲染用）。 */
export const GROUND_Y = 300
/** 绳子旋转中心 y（髋部高度，渲染用）。 */
export const PIVOT_Y = 230
/** 绳长（旋转半径，渲染用）。 */
export const ROPE_R = 78
/** 起跳速度 px/s（向上为正）。 */
const JUMP_V = 680
/** 重力加速度 px/s^2。 */
const GRAVITY = 2600
/** 起跳后的最短再起跳间隔 s。 */
const JUMP_COOLDOWN = 0.15
/** 判定“在空中”的最小离地高度 px。 */
const MIN_AIR = 3
/** 绳子指向正下方（扫过脚下）的角度。 */
export const FOOT_ANGLE = Math.PI / 2
/** 每名玩家的初始生命。 */
export const LIVES_PER_PLAYER = 2
/** 每关需要的累计成功分。 */
export const LEVEL_GOAL = 8
/** 关卡总数。 */
export const LEVEL_COUNT = 5
/** 双摇挑战关（最后一关）。 */
export const DOUBLE_LEVEL = LEVEL_COUNT
/** 双摇关角速度倍率。 */
export const DOUBLE_MULT = 2.4
/** 第 1 关角速度 rad/s。 */
export const OMEGA_BASE = 4.0
/** 每升一关的角速度增量 rad/s。 */
const OMEGA_STEP = 0.6
/** 开局/升关转速微抖幅度（±4%）。 */
const OMEGA_JITTER = 0.08

/** 2π。 */
const TAU = Math.PI * 2

/** 一步内产生、供组装层消费的事件。 */
export interface JumpRopeEvent {
  kind: 'hit' | 'trip' | 'levelup' | 'win' | 'over'
  /** 事件所属玩家。 */
  player: 0 | 1
  /** 本次成功得分增量（hit 为 1 或 2，其余为 0）。 */
  count: number
}

export interface JumpRopeState {
  phase: 'playing' | 'over' | 'win'
  /** 绳角 rad（不取模、单调递增；FOOT_ANGLE + 2πk 为扫过脚下时刻）。 */
  ropeAngle: number
  /** 角速度 rad/s。 */
  ropeOmega: number
  /** 竖直速度 px/s（向上为正）。 */
  vy: number
  /** 离地高度 px（0 = 在地上）。 */
  y: number
  /** 再起跳冷却剩余 s。 */
  cooldown: number
  /** 当前玩家的连续成功分（绊绳清零）。 */
  hits: number
  /** 当前行动玩家。 */
  turn: 0 | 1
  /** 关卡（1..LEVEL_COUNT）。 */
  level: number
  /** 两名玩家的剩余生命。 */
  lives: [number, number]
  /** 双摇关标记（空中过绳一次计 2 分）。 */
  double: boolean
  /** 与 phase === 'over' 同步的布尔镜像（组装层/测试便捷）。 */
  over: boolean
  /** 暂停（step 空转，渲染层显示暂停遮罩）。 */
  paused: boolean
  /** 帮助面板开关（渲染层读取）。 */
  helpOpen: boolean
  /** 累计成功分（两名玩家合计，即计分板分数）。 */
  totalHits: number
  /** 已进行时间 s。 */
  t: number
  /** 注入的确定性随机源。 */
  rng: () => number
}

/**
 * mulberry32 确定性随机数发生器。
 * @param seed - 非负整数种子。
 * @returns 返回 [0,1) 均匀随机数的函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 第 level 关的基础角速度：档位随关卡线性递增，双摇关再乘倍率。
 * @param level - 关卡（越界值会被钳到 1..LEVEL_COUNT）。
 * @returns 该关角速度 rad/s（不含运行时微抖）。
 */
export function tierOmega(level: number): number {
  const clamped = Math.max(1, Math.min(LEVEL_COUNT, level))
  const base = OMEGA_BASE + (clamped - 1) * OMEGA_STEP
  return clamped === DOUBLE_LEVEL ? base * DOUBLE_MULT : base
}

/**
 * 累计成功分对应的关卡（封顶 LEVEL_COUNT）。
 * @param totalHits - 累计成功分。
 * @returns 关卡号 1..LEVEL_COUNT。
 */
export function levelForHits(totalHits: number): number {
  return Math.min(LEVEL_COUNT, 1 + Math.floor(totalHits / LEVEL_GOAL))
}

/**
 * 当前角度再转多少弧度会下一次扫过脚下。
 * @param angle - 绳角 rad（任意值，含不取模的累积角）。
 * @returns 前向角距 [0, 2π)。
 */
export function forwardToFoot(angle: number): number {
  const rel = (((angle - FOOT_ANGLE) % TAU) + TAU) % TAU
  return rel === 0 ? 0 : TAU - rel
}

/**
 * 节奏提示强度 0..1：绳过头顶进入下摆半圈后从 0 渐亮，距脚下最后
 * 1.2 rad 满强度；上摆半圈（远离脚下）恒为 0。给玩家“准备起跳”的
 * 地面预告闪光。
 * @param state - 游戏状态。
 * @returns 闪光强度 0..1。
 */
export function footFlash(state: JumpRopeState): number {
  const d = forwardToFoot(state.ropeAngle)
  if (d >= Math.PI) return 0
  return Math.min(1, (Math.PI - d) / 1.2)
}

/**
 * 开一局：绳从头顶附近起转（开局有接近半圈的反应时间），角度与
 * 转速各带一次取自注入 rng 的微抖。
 * @param rng - 注入的确定性随机源（如 mulberry32(seed)）。
 * @returns 初始状态。
 */
export function createState(rng: () => number = Math.random): JumpRopeState {
  const angle = FOOT_ANGLE + Math.PI + (rng() - 0.5) * 0.6
  const omega = OMEGA_BASE * (1 + (rng() - 0.5) * OMEGA_JITTER)
  return {
    phase: 'playing',
    ropeAngle: angle,
    ropeOmega: omega,
    vy: 0,
    y: 0,
    cooldown: 0,
    hits: 0,
    turn: 0,
    level: 1,
    lives: [LIVES_PER_PLAYER, LIVES_PER_PLAYER],
    double: false,
    over: false,
    paused: false,
    helpOpen: false,
    totalHits: 0,
    t: 0,
    rng,
  }
}

/**
 * 推进一帧：先处理起跳（落地且冷却完毕才生效），再积分竖直物理，
 * 再转绳并用整圈计数差判定本帧扫脚次数；每次扫脚按空中/地上分别
 * 记成功或绊绳。暂停或已结束时空转。
 * @param state - 局面（原地修改）。
 * @param dt - 时长 s（上游已钳制到 ≤ 0.05）。
 * @param jumpEdge - 本帧是否按下起跳（边沿触发，仅本帧有效）。
 * @returns 本帧产生的事件列表（可能为空）。
 */
export function step(state: JumpRopeState, dt: number, jumpEdge: boolean): JumpRopeEvent[] {
  if (state.paused || state.over || state.phase !== 'playing') return []
  state.t += dt
  if (jumpEdge && state.y <= 0 && state.cooldown <= 0) {
    state.vy = JUMP_V
    state.cooldown = JUMP_COOLDOWN
  }
  if (state.cooldown > 0) state.cooldown = Math.max(0, state.cooldown - dt)
  state.vy -= GRAVITY * dt
  state.y += state.vy * dt
  if (state.y <= 0 && state.vy <= 0) {
    state.y = 0
    state.vy = 0
  }
  const prev = state.ropeAngle
  state.ropeAngle = prev + state.ropeOmega * dt
  const crossings =
    Math.floor((state.ropeAngle - FOOT_ANGLE) / TAU) - Math.floor((prev - FOOT_ANGLE) / TAU)
  const events: JumpRopeEvent[] = []
  for (let i = 0; i < crossings; i += 1) {
    if (state.y > MIN_AIR) {
      const gain = state.double ? 2 : 1
      state.hits += gain
      state.totalHits += gain
      events.push({ kind: 'hit', player: state.turn, count: gain })
      if (state.totalHits >= LEVEL_COUNT * LEVEL_GOAL) {
        state.phase = 'win'
        events.push({ kind: 'win', player: state.turn, count: 0 })
        return events
      }
      const next = levelForHits(state.totalHits)
      if (next > state.level) {
        state.level = next
        state.double = next === DOUBLE_LEVEL
        state.ropeOmega = tierOmega(next) * (1 + (state.rng() - 0.5) * OMEGA_JITTER)
        events.push({ kind: 'levelup', player: state.turn, count: 0 })
      }
    } else {
      const player = state.turn
      state.lives[player] -= 1
      state.hits = 0
      events.push({ kind: 'trip', player, count: 0 })
      if (state.lives[0] <= 0 && state.lives[1] <= 0) {
        state.phase = 'over'
        state.over = true
        events.push({ kind: 'over', player, count: 0 })
        return events
      }
      const other: 0 | 1 = player === 0 ? 1 : 0
      if (state.lives[other] > 0) state.turn = other
    }
  }
  return events
}
