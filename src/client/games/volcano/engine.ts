/**
 * 火山大逃亡（volcano）纯逻辑：横版自动奔跑 + 跳跃的关卡制逃生。
 * 玩家从左侧喷发的火山向右奔向关卡尽头的安全区；5 关递进。
 * 无 DOM、无 canvas，全部随机来自注入的 mulberry32 rng，同 seed 下
 * 逐步重放完全确定，可直接单测。
 */

/** 逻辑视口宽（px）。 */
export const VIEW_W = 640
/** 逻辑视口高（px）。 */
export const VIEW_H = 280
/** 地面 y（画布坐标）。 */
export const GROUND_Y = 230
/** 玩家在屏幕上的固定横坐标（左缘）。 */
export const PLAYER_X = 90
/** 玩家碰撞盒宽。 */
export const PLAYER_W = 26
/** 玩家碰撞盒高。 */
export const PLAYER_H = 36
/** 满级血量。 */
export const HP_MAX = 3
/** 熔岩弹边长。 */
export const ROCK_SIZE = 22

const GRAVITY = 2400
const JUMP_V = -640
/** 上升段长按的重力（松手恢复全重力，形成点按/长按两种跳高）。 */
const HOLD_GRAVITY = 1500
/** 受击后的无敌秒数（期间闪烁且不再掉血）。 */
const INVULN_S = 1.6
/** 碰撞盒四周的宽容收缩（px）。 */
const HITBOX_SHRINK = 3
/** 高弹（lob）飞行重力（比玩家重力小，弧线飘、留反应时间）。 */
const LOB_G = 600
/** 高弹从出生到越过玩家头顶的秒数（预警窗口）。 */
const LOB_T_LEAD = 0.5
/** 高弹出生高度（顶缘 y）与初速：0.5s 后恰在玩家头顶上方约 120px 处。 */
const LOB_SPAWN_Y = 165
const LOB_V0 = -200
/** 落石警示秒数。 */
const WARN_S = 0.8
/** 落石下落重力。 */
const FALL_G = 3600
/** 落石砸地后碎石堆存留秒数。 */
const RUBBLE_S = 1.0
/** 火山灰裸露多久掉 1 血。 */
const ASH_HIT_S = 0.6
/** 岩檐下火山灰的消退倍率。 */
const ASH_DECAY = 2

/** 关卡参数：长度、速度、地面障碍密度、熔岩弹频率与危险组合。 */
export interface LevelConfig {
  /** 关卡长度（世界 px），跑到头即抵达安全区。 */
  len: number
  /** 奔跑速度（世界 px/s）。 */
  speed: number
  /** 相邻地面障碍（裂缝/落石）的最小间距（px）。 */
  gapMin: number
  /** 地面障碍的最大间距（px）。 */
  gapMax: number
  /** 熔岩弹的平均生成间隔（s）。 */
  rockEvery: number
  /** 本关是否出现落石。 */
  fallers: boolean
  /** 本关是否出现火山灰窗口。 */
  hail: boolean
}

/** 5 关难度表：速度、障碍密度与危险组合逐关递增。 */
export const LEVELS: readonly LevelConfig[] = [
  { len: 2200, speed: 220, gapMin: 260, gapMax: 340, rockEvery: 2.6, fallers: false, hail: false },
  { len: 2400, speed: 250, gapMin: 240, gapMax: 320, rockEvery: 2.2, fallers: false, hail: false },
  { len: 2600, speed: 280, gapMin: 220, gapMax: 300, rockEvery: 1.9, fallers: true, hail: false },
  { len: 2800, speed: 310, gapMin: 210, gapMax: 290, rockEvery: 1.7, fallers: true, hail: true },
  { len: 3000, speed: 340, gapMin: 200, gapMax: 280, rockEvery: 1.5, fallers: true, hail: true },
]

/** 地面岩浆裂缝：必须跳过的静止矩形。 */
export interface Crack {
  kind: 'crack'
  /** 世界横坐标（左缘）。 */
  wx: number
  /** 裂缝宽（px）。 */
  w: number
}

/** 落石：先在顶部警示，再下落，砸地后短暂留碎石堆。 */
export interface Faller {
  kind: 'faller'
  /** 世界横坐标。 */
  wx: number
  /** idle 未激活 / warn 警示 / fall 下落 / rubble 碎石堆。 */
  phase: 'idle' | 'warn' | 'fall' | 'rubble'
  /** 阶段计时（s）。 */
  t: number
  /** 落石顶缘 y（仅 fall 阶段有效）。 */
  y: number
  /** 落石竖直速度。 */
  vy: number
  /** 碎石堆剩余秒数。 */
  life: number
}

/** 岩檐：火山灰窗口内站入其下可免伤。 */
export interface Overhang {
  /** 世界横坐标（左缘）。 */
  wx: number
  /** 岩檐宽（px）。 */
  w: number
}

/** 火山灰窗口：世界坐标区间 [from, to) 内下灰雹。 */
export interface HailWindow {
  from: number
  to: number
}

/** 熔岩弹：高弹为从身后越过玩家头顶的抛物线岩浆弹（只撞滞空者），
 * 低弹为贴地滚行的滚石（必须跳过）；两者交替生成。 */
export interface Rock {
  /** 世界横坐标（左缘）。 */
  wx: number
  /** 世界速度（> 本关 speed，会追上玩家）。 */
  vx: number
  /** 顶缘 y。 */
  y: number
  /** 竖直速度（仅 lob 上升/下落期有效）。 */
  vy: number
  /** lob 抛物线弹 / roller 贴地滚石。 */
  kind: 'lob' | 'roller'
}

/** 帧输入：jumpEdge 为按下沿，jumpHeld 为按住电平（长按跳更高）。 */
export interface VolcanoInput {
  jumpEdge: boolean
  jumpHeld: boolean
}

export interface VolcanoState {
  /** 跑步进度（世界 px，0 到 LEVELS[level].len）。 */
  x: number
  /** 玩家顶缘 y。 */
  y: number
  /** 玩家竖直速度。 */
  vy: number
  /** 当前血量（0-3）。 */
  hp: number
  /** 本局累计秒数（结束后冻结）。 */
  time: number
  /** 当前关卡下标（0-4）。 */
  level: number
  /** 局面结束（失败或通关）。 */
  over: boolean
  /** true 为通关（5 关全部通过）。 */
  won: boolean
  /** 是否在地面。 */
  onGround: boolean
  /** 受击无敌剩余秒数。 */
  invuln: number
  /** 火山灰累积秒数（裸露加、岩檐下减）。 */
  ash: number
  /** 地面障碍（裂缝 + 落石）。 */
  obstacles: (Crack | Faller)[]
  /** 岩檐列表。 */
  overhangs: Overhang[]
  /** 火山灰窗口列表。 */
  hails: HailWindow[]
  /** 活动熔岩弹列表。 */
  rocks: Rock[]
  /** 距下一颗熔岩弹的秒数。 */
  nextRockIn: number
  /** 上一颗熔岩弹是否高弹（交替用）。 */
  lastRockHigh: boolean
  /** 注入的确定性 rng。 */
  rng: () => number
}

/** mulberry32 种子随机数发生器（确定性，[0, 1)）。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 矩形（纯几何碰撞用）。 */
export interface Rect { x: number; y: number; w: number; h: number }

/** 宽容收缩后的 AABB 相交判定。 */
export function collides(a: Rect, b: Rect): boolean {
  const ax0 = a.x + HITBOX_SHRINK
  const ax1 = a.x + a.w - HITBOX_SHRINK
  const ay0 = a.y + HITBOX_SHRINK
  const ay1 = a.y + a.h - HITBOX_SHRINK
  const bx0 = b.x + HITBOX_SHRINK
  const bx1 = b.x + b.w - HITBOX_SHRINK
  const by0 = b.y + HITBOX_SHRINK
  const by1 = b.y + b.h - HITBOX_SHRINK
  return ax0 < bx1 && ax1 > bx0 && ay0 < by1 && ay1 > by0
}

/** 玩家当前碰撞盒。 */
export function playerRect(state: VolcanoState): Rect {
  return { x: PLAYER_X, y: state.y, w: PLAYER_W, h: PLAYER_H }
}

/** 裂缝的碰撞盒（屏幕坐标）。 */
export function crackRect(crack: Crack, x: number): Rect {
  return { x: crack.wx - x, y: GROUND_Y - 10, w: crack.w, h: 10 }
}

/** 熔岩弹的碰撞盒（屏幕坐标）。 */
export function rockRect(rock: Rock, x: number): Rect {
  return { x: rock.wx - x, y: rock.y, w: ROCK_SIZE, h: ROCK_SIZE }
}

/** 落石碎石堆的碰撞盒（屏幕坐标；仅 rubble 阶段参与碰撞）。 */
export function fallerRect(faller: Faller, x: number): Rect {
  return { x: faller.wx - x - 14, y: GROUND_Y - 16, w: 36, h: 16 }
}

/** 生成一关的地面障碍、岩檐与火山灰窗口（全部来自注入 rng）。 */
function genLevel(level: number, rng: () => number): {
  obstacles: (Crack | Faller)[]
  overhangs: Overhang[]
  hails: HailWindow[]
} {
  const cfg = LEVELS[level]!
  const obstacles: (Crack | Faller)[] = []
  let wx = 320
  const end = cfg.len - 240
  while (wx < end) {
    if (cfg.fallers && rng() < 0.3) {
      obstacles.push({ kind: 'faller', wx, phase: 'idle', t: 0, y: 12, vy: 0, life: 0 })
    } else {
      const w = 46 + Math.floor(rng() * 26)
      obstacles.push({ kind: 'crack', wx, w })
    }
    wx += cfg.gapMin + rng() * (cfg.gapMax - cfg.gapMin)
  }
  const overhangs: Overhang[] = []
  const hails: HailWindow[] = []
  if (cfg.hail) {
    for (let from = 500; from + 380 < cfg.len - 200; from += 780) {
      hails.push({ from, to: from + 380 })
      overhangs.push({ wx: from + 60, w: 260 })
    }
  }
  return { obstacles, overhangs, hails }
}

/**
 * 开新的一局。
 * @param rng - 注入的随机数发生器（同 seed 重放确定）。
 */
export function createState(rng: () => number = Math.random): VolcanoState {
  const gen = genLevel(0, rng)
  return {
    x: 0,
    y: GROUND_Y - PLAYER_H,
    vy: 0,
    hp: HP_MAX,
    time: 0,
    level: 0,
    over: false,
    won: false,
    onGround: true,
    invuln: 0,
    ash: 0,
    obstacles: gen.obstacles,
    overhangs: gen.overhangs,
    hails: gen.hails,
    rocks: [],
    nextRockIn: 1.6 + rng(),
    lastRockHigh: rng() < 0.5,
    rng,
  }
}

/** 掉 1 血并结算失败（无敌期间不掉）。 */
function damage(state: VolcanoState): void {
  if (state.invuln > 0) return
  state.hp -= 1
  state.invuln = INVULN_S
  if (state.hp <= 0) {
    state.hp = 0
    state.over = true
  }
}

/** 玩家是否在任一岩檐下（按屏幕坐标）。 */
function underOverhang(state: VolcanoState): boolean {
  const left = PLAYER_X + 4
  const right = PLAYER_X + PLAYER_W - 4
  for (const oh of state.overhangs) {
    const a = oh.wx - state.x
    if (right > a && left < a + oh.w) return true
  }
  return false
}

/** 玩家是否处于火山灰窗口内。 */
function inHail(state: VolcanoState): boolean {
  const center = state.x + PLAYER_X + PLAYER_W / 2
  for (const h of state.hails) {
    if (center >= h.from && center < h.to) return true
  }
  return false
}

/**
 * 推进 dt 秒。
 * @param state - 局面（原地修改）。
 * @param dt - 步长秒（上游已钳制到 <= 1/30）。
 * @param input - 本帧输入。
 */
export function step(state: VolcanoState, dt: number, input: VolcanoInput): void {
  if (state.over) return
  const cfg = LEVELS[state.level]!
  state.time += dt
  if (state.invuln > 0) state.invuln = Math.max(0, state.invuln - dt)

  // 玩家竖直物理：按下沿起跳；上升段长按用低重力，跳得更高。
  if (input.jumpEdge && state.onGround) {
    state.vy = JUMP_V
    state.onGround = false
  }
  if (!state.onGround) {
    const g = input.jumpHeld && state.vy < 0 ? HOLD_GRAVITY : GRAVITY
    state.vy += g * dt
    state.y += state.vy * dt
    const floor = GROUND_Y - PLAYER_H
    if (state.y >= floor) {
      state.y = floor
      state.vy = 0
      state.onGround = true
    }
  }

  // 自动奔跑与过关判定。
  state.x += cfg.speed * dt
  if (state.x + PLAYER_X >= cfg.len) {
    if (state.level >= LEVELS.length - 1) {
      state.over = true
      state.won = true
      return
    }
    state.level += 1
    const gen = genLevel(state.level, state.rng)
    state.obstacles = gen.obstacles
    state.overhangs = gen.overhangs
    state.hails = gen.hails
    state.rocks = []
    state.x = 0
    state.hp = HP_MAX
    state.ash = 0
    state.invuln = 0.5
    state.nextRockIn = 1.6 + state.rng()
    return
  }

  // 地面障碍推进：落石激活 / 警示 / 下落 / 碎石堆，过界的裂缝清除。
  const live: (Crack | Faller)[] = []
  for (const ob of state.obstacles) {
    if (ob.kind === 'crack') {
      if (ob.wx - state.x > -140) live.push(ob)
      continue
    }
    const f = ob
    if (f.phase === 'idle') {
      if (f.wx - state.x < 380) {
        f.phase = 'warn'
        f.t = 0
      }
      live.push(f)
    } else if (f.phase === 'warn') {
      f.t += dt
      if (f.t >= WARN_S) {
        f.phase = 'fall'
        f.y = 12
        f.vy = 0
      }
      live.push(f)
    } else if (f.phase === 'fall') {
      f.vy += FALL_G * dt
      f.y += f.vy * dt
      if (f.y >= GROUND_Y - 20) {
        f.phase = 'rubble'
        f.life = RUBBLE_S
      }
      live.push(f)
    } else {
      f.life -= dt
      if (f.life > 0) live.push(f)
    }
  }
  state.obstacles = live

  // 熔岩弹：定时生成、高/低弹交替。
  // 高弹（lob）：从画面左侧进入、以飘缓的抛物线在 LOB_T_LEAD 秒后
  // 越过玩家头顶上方约 100px 处——只撞滞空中的玩家，站地即可躲过，
  // 落地后化作滚石向前滚走。低弹（roller）：贴地滚行、比玩家快，
  // 追上时必须跳过。
  state.nextRockIn -= dt
  if (state.nextRockIn <= 0) {
    // 滚石不在裂缝临近时生成：避免「跳滚石却落在裂缝上」的叠加死局，
    // 改为稍后再生（rng 不消耗，重放确定）。
    const crackNear = state.obstacles.some((ob) => ob.kind === 'crack'
      && ob.wx - state.x - (PLAYER_X + PLAYER_W) > -40
      && ob.wx - state.x - (PLAYER_X + PLAYER_W) < 260)
    if (crackNear) {
      state.nextRockIn = 0.4
    } else {
      state.lastRockHigh = !state.lastRockHigh
      const vx = cfg.speed + 130 + state.rng() * 70
      if (state.lastRockHigh) {
        const target = state.x + PLAYER_X + PLAYER_W / 2 - ROCK_SIZE / 2 + (cfg.speed - vx) * LOB_T_LEAD
        state.rocks.push({ wx: target, vx, y: LOB_SPAWN_Y, vy: LOB_V0, kind: 'lob' })
      } else {
        state.rocks.push({ wx: state.x - 60, vx, y: GROUND_Y - ROCK_SIZE, vy: 0, kind: 'roller' })
      }
      state.nextRockIn = Math.max(0.7, cfg.rockEvery + (state.rng() - 0.5) * 0.8)
    }
  }
  const rocksLive: Rock[] = []
  for (const rock of state.rocks) {
    rock.wx += rock.vx * dt
    if (rock.kind === 'lob') {
      rock.vy += LOB_G * dt
      rock.y += rock.vy * dt
      if (rock.vy > 0 && rock.y >= GROUND_Y - ROCK_SIZE) {
        rock.kind = 'roller'
        rock.y = GROUND_Y - ROCK_SIZE
        rock.vy = 0
      }
    } else {
      rock.y = GROUND_Y - ROCK_SIZE
    }
    if (rock.wx - state.x < VIEW_W + 80) rocksLive.push(rock)
  }
  state.rocks = rocksLive

  // 碰撞：裂缝、碎石堆阶段的落石、熔岩弹。
  // 落石的下落段不判碰撞（警示 0.8s + 落地碎石堆才是威胁，
  // 下落段撞击对滞空玩家不可反制，只做视觉压迫）。
  const pr = playerRect(state)
  for (const ob of state.obstacles) {
    const rect = ob.kind === 'crack'
      ? crackRect(ob, state.x)
      : (ob.phase === 'rubble' ? fallerRect(ob, state.x) : null)
    if (rect !== null && collides(pr, rect)) {
      damage(state)
      if (state.over) return
    }
  }
  for (const rock of state.rocks) {
    if (collides(pr, rockRect(rock, state.x))) {
      damage(state)
      if (state.over) return
    }
  }

  // 火山灰：窗口内裸露累积、岩檐下消退，满则掉血。
  if (inHail(state)) {
    if (underOverhang(state)) {
      state.ash = Math.max(0, state.ash - dt * ASH_DECAY)
    } else {
      // 灰雹中滞空三倍累积:灰窗内「尽量别跳」成为真实权衡——
      // 落地穿檐外短裸露段安全,被迫跳裂缝/滚石才可能挨灰。
      state.ash += dt * (state.onGround ? 1 : 3)
      if (state.ash >= ASH_HIT_S) {
        state.ash = 0
        damage(state)
      }
    }
  } else {
    state.ash = Math.max(0, state.ash - dt * ASH_DECAY)
  }
}
