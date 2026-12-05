/**
 * 塔台指挥（ATC）纯逻辑：顶视雷达空域，飞机携带航向/高度层/速度/燃油从
 * 四边随机进场；玩家指挥其对准底部跑道（左进右出，降落航向 0° 即正东）降
 * 落。同层两机距离过近先记警告（渲染闪烁），小于坠机半径即失败；单机燃油
 * 耗尽、完全进入雷达后再出界均判失败。每关需降落的目标数递增、进场间隔递
 * 减，共 5 关。所有随机都来自注入的 rng（mulberry32），同 seed 下逐步重放
 * 完全确定。时间单位秒，坐标单位逻辑像素（画布 y 向下，航向 90° 为正南）。
 */

/** 逻辑画布宽。 */
export const VIEW_W = 480
/** 逻辑画布高。 */
export const VIEW_H = 640

/** 跑道左端 x（入口区起点）。 */
export const RX1 = 120
/** 跑道右端 x。 */
export const RX2 = 420
/** 跑道中线 y（降落航线高度）。 */
export const RY = 584
/** 跑道矩形顶边 y。 */
export const RUNWAY_TOP = 572
/** 跑道矩形高。 */
export const RUNWAY_H = 24
/** 入口区宽（自 RX1 起）。 */
export const ENTRY_W = 110
/** 入口区相对中线 y 的半高。 */
export const ENTRY_HALF_Y = 30

/** 每次转向的角度（度）。 */
export const TURN_STEP = 15
/** 最大高度层（0-5）。 */
export const ALT_MAX = 5
/** 快速 px/s。 */
export const FAST_SPEED = 62
/** 慢速 px/s（落地必须慢速）。 */
export const SLOW_SPEED = 32
/** 对准跑道方向的容差（度），18° 对新手更宽容。 */
export const ALIGN_TOL = 18
/** 同层警告半径 px。 */
export const WARN_R = 30
/** 同层坠机半径 px。 */
export const CRASH_R = 14
/** 每机燃油秒数。 */
export const FUEL_SECONDS = 100
/** 总关数。 */
export const LEVEL_COUNT = 5

/** mulberry32 伪随机数生成器：小而快，同 seed 序列确定。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x9e3779f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 一架进场飞机。 */
export interface AtcPlane {
  /** 呼号编号（递增，显示为 A+id）。 */
  id: number
  /** 位置 x。 */
  x: number
  /** 位置 y。 */
  y: number
  /** 航向（度，0=正东，90=正南）。 */
  heading: number
  /** 高度层 0-5。 */
  alt: number
  /** 当前速度 px/s（FAST_SPEED 或 SLOW_SPEED）。 */
  speed: number
  /** 剩余燃油秒数。 */
  fuel: number
  /** 完全进入雷达区后置 true（此后出界判失败）。 */
  entered: boolean
}

/** 局面阶段。 */
export type AtcPhase = 'playing' | 'over' | 'win'

/** 一对同层告警飞机（存 id）。 */
export interface AtcWarning {
  /** 甲机 id。 */
  a: number
  /** 乙机 id。 */
  b: number
}

/** 完整游戏状态（纯数据，无 DOM）。 */
export interface AtcState {
  /** 注入的随机源。 */
  rng: () => number
  /** 空域中的飞机。 */
  planes: AtcPlane[]
  /** 选中飞机 id（null 未选）。 */
  selected: number | null
  /** 下一架飞机的 id。 */
  nextId: number
  /** 距下一次进场秒数。 */
  spawnTimer: number
  /** 本关已进场架数。 */
  spawnedThisLevel: number
  /** 本关已降落架数。 */
  landed: number
  /** 当前关（0 基）。 */
  level: number
  /** 得分。 */
  score: number
  /** 阶段。 */
  phase: AtcPhase
  /** 是否已结束（over 或 win）。 */
  over: boolean
  /** 失败原因（over 时非空）。 */
  reason: 'crash' | 'fuel' | 'exit' | null
  /** 横幅文案。 */
  banner: string
  /** 横幅剩余秒数。 */
  bannerTimer: number
  /** 本步同层告警对。 */
  warnings: AtcWarning[]
  /** 帮助面板开关（渲染层读取）。 */
  helpOpen: boolean
  /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
  paused: boolean
  /** 累计模拟秒数。 */
  time: number
}

/** 第 level 关（0 基）需降落的架数，随关递增。 */
export function levelTarget(level: number): number {
  return 2 + level
}

/** 第 level 关（0 基）的进场间隔秒数，随关递减，下限 4.5。 */
export function spawnInterval(level: number): number {
  return Math.max(4.5, 10 - level * 0.9)
}

/** 新建一局（第 1 关，注入 rng）。 */
export function createState(rng: () => number): AtcState {
  return {
    rng,
    planes: [],
    selected: null,
    nextId: 1,
    spawnTimer: 2.5,
    spawnedThisLevel: 0,
    landed: 0,
    level: 0,
    score: 0,
    phase: 'playing',
    over: false,
    reason: null,
    banner: '第 1 关',
    bannerTimer: 2,
    warnings: [],
    helpOpen: false,
    paused: false,
    time: 0,
  }
}

/** 两航向角差归一到 [-180,180)。 */
export function headingDiff(a: number, b: number): number {
  return ((((a - b) % 360) + 540) % 360) - 180
}

/** 从四边随机生成一架进场飞机（位置在边缘外，航向大致垂直入界）。 */
function spawnPlane(state: AtcState): void {
  const rng = state.rng
  const side = Math.floor(rng() * 4)
  const id = state.nextId
  state.nextId += 1
  let x = 0
  let y = 0
  let heading = 0
  if (side === 0) {
    x = 60 + rng() * (VIEW_W - 120)
    y = -12
    heading = 90 + (rng() - 0.5) * 60
  } else if (side === 1) {
    x = VIEW_W + 12
    y = 60 + rng() * 420
    heading = 180 + (rng() - 0.5) * 60
  } else if (side === 2) {
    x = 40 + rng() * (VIEW_W - 80)
    y = VIEW_H + 12
    heading = 270 + (rng() - 0.5) * 60
  } else {
    x = -12
    y = 60 + rng() * 420
    heading = (rng() - 0.5) * 60
  }
  state.planes.push({
    id,
    x,
    y,
    heading: (heading + 360) % 360,
    alt: 1 + Math.floor(rng() * 2),
    speed: FAST_SPEED,
    fuel: FUEL_SECONDS,
    entered: false,
  })
}

/** 判定一架飞机是否满足落地条件（层 0、慢速、对准、在入口区内）。 */
function canLand(p: AtcPlane): boolean {
  return (
    p.alt === 0
    && p.speed === SLOW_SPEED
    && Math.abs(headingDiff(p.heading, 0)) <= ALIGN_TOL
    && p.x >= RX1
    && p.x <= RX1 + ENTRY_W
    && Math.abs(p.y - RY) <= ENTRY_HALF_Y
  )
}

/** 置为失败（reason 记原因）。 */
function fail(state: AtcState, reason: 'crash' | 'fuel' | 'exit'): void {
  state.phase = 'over'
  state.over = true
  state.reason = reason
  state.warnings = []
}

/**
 * 推进一帧（就地修改）：进场、移动、燃油、出界、落地计分、同层告警与
 * 坠机、过关切换。结束后（over/win）或 paused 时为空操作。
 * @param state - 游戏状态。
 * @param dt - 帧间隔秒数。
 */
export function step(state: AtcState, dt: number): void {
  if (state.phase !== 'playing' || state.paused) return
  state.time += dt
  if (state.bannerTimer > 0) state.bannerTimer = Math.max(0, state.bannerTimer - dt)

  if (state.spawnedThisLevel < levelTarget(state.level)) {
    state.spawnTimer -= dt
    if (state.spawnTimer <= 0) {
      spawnPlane(state)
      state.spawnedThisLevel += 1
      state.spawnTimer = spawnInterval(state.level)
    }
  }

  for (const p of state.planes) {
    p.fuel -= dt
    const rad = (p.heading * Math.PI) / 180
    p.x += Math.cos(rad) * p.speed * dt
    p.y += Math.sin(rad) * p.speed * dt
    if (!p.entered && p.x >= 16 && p.x <= VIEW_W - 16 && p.y >= 16 && p.y <= VIEW_H - 16) {
      p.entered = true
    }
  }

  for (const p of state.planes) {
    if (p.fuel <= 0) {
      fail(state, 'fuel')
      return
    }
  }
  for (const p of state.planes) {
    if (p.entered && (p.x < -12 || p.x > VIEW_W + 12 || p.y < -12 || p.y > VIEW_H + 12)) {
      fail(state, 'exit')
      return
    }
  }

  const landedNow: AtcPlane[] = []
  state.planes = state.planes.filter((p) => {
    if (canLand(p)) {
      landedNow.push(p)
      return false
    }
    return true
  })
  if (landedNow.length > 0) {
    for (const p of landedNow) {
      state.landed += 1
      state.score += 100 + Math.floor(Math.max(0, p.fuel))
    }
    if (state.selected !== null && landedNow.some((p) => p.id === state.selected)) {
      state.selected = null
    }
    state.banner = '安全落地 +' + (landedNow.length * 100)
    state.bannerTimer = 1.2
    if (state.landed >= levelTarget(state.level)) {
      if (state.level + 1 >= LEVEL_COUNT) {
        state.phase = 'win'
        state.over = true
        state.banner = '全部通关'
        return
      }
      state.level += 1
      state.landed = 0
      state.spawnedThisLevel = 0
      state.planes = []
      state.selected = null
      state.spawnTimer = spawnInterval(state.level)
      state.banner = '第 ' + (state.level + 1) + ' 关'
      state.bannerTimer = 2
    }
  }

  state.warnings = []
  for (let i = 0; i < state.planes.length; i += 1) {
    for (let j = i + 1; j < state.planes.length; j += 1) {
      const a = state.planes[i]!
      const b = state.planes[j]!
      if (a.alt !== b.alt) continue
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (d < CRASH_R) {
        fail(state, 'crash')
        return
      }
      if (d < WARN_R) state.warnings.push({ a: a.id, b: b.id })
    }
  }
}

/**
 * 选中一架飞机（id 不存在则忽略）。
 * @param state - 游戏状态。
 * @param id - 目标飞机 id。
 */
export function selectPlane(state: AtcState, id: number): void {
  if (state.planes.some((p) => p.id === id)) state.selected = id
}

/** 取消选中。 */
export function clearSelection(state: AtcState): void {
  state.selected = null
}

/**
 * 按 id 顺序循环切换选中（Tab 前进/后退）。
 * @param state - 游戏状态。
 * @param forward - true 向后一架，false 向前一架。
 */
export function cycleSelection(state: AtcState, forward: boolean): void {
  if (state.planes.length === 0) {
    state.selected = null
    return
  }
  const ids = state.planes.map((p) => p.id).sort((m, n) => m - n)
  if (state.selected === null || !ids.includes(state.selected)) {
    state.selected = ids[0]!
    return
  }
  const idx = ids.indexOf(state.selected)
  const step = forward ? 1 : -1
  state.selected = ids[(idx + step + ids.length) % ids.length]!
}

/** 当前选中飞机（无则 null）。 */
function selectedPlane(state: AtcState): AtcPlane | null {
  if (state.selected === null) return null
  return state.planes.find((p) => p.id === state.selected) ?? null
}

/**
 * 对选中机转向一次（每次 15°；结束/暂停时忽略）。
 * @param state - 游戏状态。
 * @param dir - 1 右转（航向增大），-1 左转。
 */
export function commandTurn(state: AtcState, dir: 1 | -1): void {
  const p = selectedPlane(state)
  if (p === null || state.phase !== 'playing' || state.paused) return
  p.heading = (((p.heading + dir * TURN_STEP) % 360) + 360) % 360
}

/**
 * 对选中机升降一层（钳到 0-5；结束/暂停时忽略）。
 * @param state - 游戏状态。
 * @param delta - 1 爬升，-1 下降。
 */
export function commandAlt(state: AtcState, delta: 1 | -1): void {
  const p = selectedPlane(state)
  if (p === null || state.phase !== 'playing' || state.paused) return
  p.alt = Math.min(ALT_MAX, Math.max(0, p.alt + delta))
}

/** 对选中机切换快/慢速（结束/暂停时忽略）。 */
export function commandSpeed(state: AtcState): void {
  const p = selectedPlane(state)
  if (p === null || state.phase !== 'playing' || state.paused) return
  p.speed = p.speed === FAST_SPEED ? SLOW_SPEED : FAST_SPEED
}
