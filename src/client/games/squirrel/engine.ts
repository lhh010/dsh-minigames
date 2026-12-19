/**
 * 松鼠藏坚果（squirrel）纯逻辑引擎：俯视网格草地上的两阶段空间记忆游戏。
 * 秋天阶段限时把散落在树旁的坚果（一次最多携带一颗）走格拾取，按空格
 * 埋进脚下形成土堆；埋够配额或秋时耗尽即入冬。冬天阶段大雪抹平一切
 * 视觉差异，土堆全部不可见，饥饿条持续下降：凭记忆走回埋藏格按空格
 * 挖出坚果吃掉（回满饥饿并得分），空挖一格同样消耗挖掘时长；吃完全部
 * 埋藏的坚果后走回老橡树树洞（家格）过关。饥饿耗尽、总时钟耗尽或入冬
 * 时一颗未埋均判失败。共 5 关：地图渐大、配额渐多、饥饿渐快、挖掘渐慢。
 * 本模块无 DOM、无定时器、无全局随机，所有随机性来自注入的 mulberry32，
 * 同种子逐步重放完全确定。
 */

/** 逻辑画布宽。 */
export const VIEW_W = 640
/** 逻辑画布高。 */
export const VIEW_H = 436

/** 总关数。 */
export const LEVEL_COUNT = 5

/** 单关难度配置。 */
export interface LevelConfig {
  /** 1 基关卡号。 */
  level: number
  /** 网格列数。 */
  cols: number
  /** 网格行数。 */
  rows: number
  /** 场上树木数（既是坚果出生点也是移动障碍）。 */
  trees: number
  /** 秋天阶段时限（秒）。 */
  autumn: number
  /** 本关需埋下（并在冬天吃回）的坚果数。 */
  quota: number
  /** 饥饿条满值（秒），吃一颗坚果回满。 */
  hunger: number
  /** 单次挖掘耗时（秒），挖中与挖空相同。 */
  dig: number
  /** 本关总时钟（秒，秋天与冬天共用）。 */
  total: number
}

/** 五关配置：网格 10x7 → 12x9，配额 4 → 7，饥饿更快，挖掘更慢。 */
export const LEVELS: readonly LevelConfig[] = [
  { level: 1, cols: 10, rows: 7, trees: 4, autumn: 40, quota: 4, hunger: 24, dig: 1.0, total: 95 },
  { level: 2, cols: 11, rows: 8, trees: 5, autumn: 38, quota: 5, hunger: 22, dig: 1.1, total: 96 },
  { level: 3, cols: 11, rows: 8, trees: 6, autumn: 36, quota: 5, hunger: 20, dig: 1.2, total: 92 },
  { level: 4, cols: 12, rows: 9, trees: 7, autumn: 34, quota: 6, hunger: 19, dig: 1.3, total: 92 },
  { level: 5, cols: 12, rows: 9, trees: 8, autumn: 32, quota: 7, hunger: 18, dig: 1.4, total: 92 },
]

/** 一次格子移动后的最短移动间隔（秒），按住方向键约 8 格/秒。 */
export const MOVE_CD = 0.12
/** 每关在配额之外额外多撒的坚果数（总数 = 配额 + 3，供玩家挑选）。 */
export const NUT_EXTRA = 3
/** 埋下一颗坚果的得分。 */
export const BURY_SCORE = 5
/** 吃掉一颗坚果的基础得分。 */
export const EAT_SCORE = 15
/** 吃掉一颗坚果随关卡递增的得分系数。 */
export const EAT_LEVEL_SCORE = 3
/** 过关基础得分。 */
export const CLEAR_SCORE = 30
/** 过关随关卡递增的得分系数。 */
export const CLEAR_LEVEL_SCORE = 5
/** 记忆奖励满分（过关结算时空挖每格扣 MEMORY_PENALTY，扣到 0 为止）。 */
export const MEMORY_BONUS = 50
/** 每次空挖扣除的过关记忆奖励。 */
export const MEMORY_PENALTY = 10

/** 移动方向。 */
export type Dir = 'up' | 'down' | 'left' | 'right'
/** 阶段：秋天 / 冬天 / 失败 / 通关。 */
export type Phase = 'autumn' | 'winter' | 'over' | 'win'
/** 失败原因：无 / 饿晕 / 超时 / 入冬未埋。 */
export type FailReason = '' | 'starve' | 'timeout' | 'nothing'

/** 单格状态。 */
export interface SquirrelCell {
  /** 地形：草地可通行，树阻挡，家为老橡树树洞（起点与过关点）。 */
  kind: 'grass' | 'tree' | 'home'
  /** 秋天散落在这格上的可见坚果。 */
  nut: boolean
  /** 这格是否埋有坚果的土堆（冬天不可见，挖开即得坚果）。 */
  mound: boolean
}

/** 每帧输入：move 为按住的方向（null 不动），act 为本帧按下空格的边沿。 */
export interface SquirrelInput {
  move: Dir | null
  act: boolean
}

/** 游戏状态（全部字段就地演化）。 */
export interface SquirrelState {
  /** 注入的伪随机源。 */
  rng: () => number
  /** 网格列数 / 行数。 */
  cols: number
  rows: number
  /** 网格，下标 [y][x]。 */
  grid: SquirrelCell[][]
  /** 家格（老橡树树洞）坐标。 */
  home: { x: number, y: number }
  /** 松鼠位置与朝向（face 1 朝右，-1 朝左，仅渲染使用）。 */
  squirrel: { x: number, y: number, carrying: boolean, face: 1 | -1 }
  /** 当前阶段。 */
  phase: Phase
  /** 当前关（0 基）。 */
  level: number
  /** 本关需埋的坚果数（配额）。 */
  quota: number
  /** 秋天已埋土堆数。 */
  buried: number
  /** 冬天已吃坚果数。 */
  eaten: number
  /** 冬天需吃总数（入冬时的土堆数）。 */
  target: number
  /** 饥饿条剩余秒数（仅冬天消耗，吃坚果回满）。 */
  hunger: number
  /** 饥饿条满值秒数。 */
  hungerLimit: number
  /** 秋天阶段剩余秒数。 */
  autumnLeft: number
  /** 秋天阶段总时长秒数。 */
  autumnLimit: number
  /** 单次挖掘耗时秒数。 */
  digTime: number
  /** 本关总时钟剩余秒数。 */
  clock: number
  /** 冬天空挖次数（过关时扣记忆奖励）。 */
  emptyDigs: number
  /** 挖掘进行中剩余秒数（>0 时不能移动）。 */
  busy: number
  /** 正在挖掘的格子（挖掘结束在此格结算）。 */
  digAt: { x: number, y: number } | null
  /** 移动冷却剩余秒数。 */
  moveCd: number
  /** 累计得分（跨关累计）。 */
  score: number
  /** 累计模拟秒数（跨关累计，不随关卡重置）。 */
  time: number
  /** 最近一次过关/通关时的总时钟剩余秒数（用于胜率余量统计）。 */
  clearMargin: number
  /** 失败原因。 */
  failReason: FailReason
  /** 关卡/换季横幅文案。 */
  banner: string
  /** 横幅剩余秒数。 */
  bannerTimer: number
  /** 状态栏提示文案。 */
  notice: string
  /** 提示剩余秒数。 */
  noticeTimer: number
  /** 帮助面板开关（渲染层读取）。 */
  helpOpen: boolean
  /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
  paused: boolean
  /** 是否已结束（over 或 win）。 */
  over: boolean
}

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

/** 读出阶段（避免就地修改 phase 后在同函数内被类型收窄为旧字面量）。 */
export function readPhase(s: SquirrelState): Phase {
  return s.phase
}

/** 四方向位移表（内部使用）。 */
const DELTAS: { dx: number, dy: number }[] = [
  { dx: 0, dy: -1 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 1, dy: 0 },
]

/** 切比雪夫距离（格盘八邻域度量）。 */
function cheb(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by))
}

/** 用注入 rng 原地洗牌（Fisher-Yates）。 */
function shuffle<T>(list: T[], rng: () => number): void {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = list[i]!
    list[i] = list[j]!
    list[j] = tmp
  }
}

/** 从起点对全部可行走格做 BFS，返回可达标记矩阵。 */
function reachMap(
  grid: SquirrelCell[][], cols: number, rows: number, sx: number, sy: number,
): boolean[][] {
  const seen: boolean[][] = []
  for (let y = 0; y < rows; y += 1) seen.push(new Array<boolean>(cols).fill(false))
  seen[sy]![sx] = true
  const queue: { x: number, y: number }[] = [{ x: sx, y: sy }]
  while (queue.length > 0) {
    const cur = queue.shift()!
    for (const d of DELTAS) {
      const nx = cur.x + d.dx
      const ny = cur.y + d.dy
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
      if (seen[ny]![nx]) continue
      if (grid[ny]![nx]!.kind === 'tree') continue
      seen[ny]![nx] = true
      queue.push({ x: nx, y: ny })
    }
  }
  return seen
}

/**
 * 生成第 s.level 关的网格与开局数值：树木随机放置，彼此切比雪夫距离 >= 2、
 * 离家格 >= 3；坚果优先落在可达、贴树且离家 >= 3 的草地上，贴树格不足时
 * 退化为任意可达草地。除 score/time/clearMargin/level 外全部字段就地重置。
 * @param s - 游戏状态。
 */
function makeLevel(s: SquirrelState): void {
  const cfg = LEVELS[s.level]!
  s.cols = cfg.cols
  s.rows = cfg.rows
  const grid: SquirrelCell[][] = []
  for (let y = 0; y < cfg.rows; y += 1) {
    const row: SquirrelCell[] = []
    for (let x = 0; x < cfg.cols; x += 1) row.push({ kind: 'grass', nut: false, mound: false })
    grid.push(row)
  }
  s.grid = grid
  s.home = { x: 1, y: cfg.rows - 2 }
  grid[s.home.y]![s.home.x]!.kind = 'home'

  let placed = 0
  for (let attempt = 0; attempt < 500 && placed < cfg.trees; attempt += 1) {
    const x = Math.floor(s.rng() * cfg.cols)
    const y = Math.floor(s.rng() * cfg.rows)
    const cell = grid[y]![x]!
    if (cell.kind !== 'grass') continue
    if (cheb(x, y, s.home.x, s.home.y) < 3) continue
    let crowded = false
    for (let ty = 0; ty < cfg.rows && !crowded; ty += 1) {
      for (let tx = 0; tx < cfg.cols; tx += 1) {
        if (grid[ty]![tx]!.kind === 'tree' && cheb(x, y, tx, ty) < 2) {
          crowded = true
          break
        }
      }
    }
    if (crowded) continue
    cell.kind = 'tree'
    placed += 1
  }

  const reach = reachMap(grid, cfg.cols, cfg.rows, s.home.x, s.home.y)
  const nearTree: { x: number, y: number }[] = []
  const spare: { x: number, y: number }[] = []
  for (let y = 0; y < cfg.rows; y += 1) {
    for (let x = 0; x < cfg.cols; x += 1) {
      const cell = grid[y]![x]!
      if (cell.kind !== 'grass' || !reach[y]![x]) continue
      if (cheb(x, y, s.home.x, s.home.y) < 3) continue
      let adjacent = false
      for (let ty = Math.max(0, y - 1); ty <= Math.min(cfg.rows - 1, y + 1) && !adjacent; ty += 1) {
        for (let tx = Math.max(0, x - 1); tx <= Math.min(cfg.cols - 1, x + 1); tx += 1) {
          if (grid[ty]![tx]!.kind === 'tree') {
            adjacent = true
            break
          }
        }
      }
      if (adjacent) nearTree.push({ x, y })
      else spare.push({ x, y })
    }
  }
  shuffle(nearTree, s.rng)
  shuffle(spare, s.rng)
  const need = cfg.quota + NUT_EXTRA
  const chosen = nearTree.slice(0, need)
  if (chosen.length < need) chosen.push(...spare.slice(0, need - chosen.length))
  for (const c of chosen) grid[c.y]![c.x]!.nut = true

  s.quota = cfg.quota
  s.buried = 0
  s.eaten = 0
  s.target = 0
  s.hungerLimit = cfg.hunger
  s.hunger = cfg.hunger
  s.autumnLimit = cfg.autumn
  s.autumnLeft = cfg.autumn
  s.digTime = cfg.dig
  s.clock = cfg.total
  s.emptyDigs = 0
  s.busy = 0
  s.digAt = null
  s.moveCd = 0
  s.squirrel = { x: s.home.x, y: s.home.y, carrying: false, face: 1 }
  s.phase = 'autumn'
  s.failReason = ''
  s.banner = '第 ' + (s.level + 1) + ' 关 · 秋天'
  s.bannerTimer = 2
  s.notice = '限时 ' + cfg.autumn + ' 秒：捡起坚果，空格埋下 ' + cfg.quota + ' 颗'
  s.noticeTimer = 3
}

/**
 * 新建一局（第 1 关，注入 rng）。
 * @param rng - 注入的伪随机源（建议 mulberry32）。
 * @returns 初始游戏状态。
 */
export function createState(rng: () => number): SquirrelState {
  const s: SquirrelState = {
    rng,
    cols: 0,
    rows: 0,
    grid: [],
    home: { x: 0, y: 0 },
    squirrel: { x: 0, y: 0, carrying: false, face: 1 },
    phase: 'autumn',
    level: 0,
    quota: 0,
    buried: 0,
    eaten: 0,
    target: 0,
    hunger: 0,
    hungerLimit: 0,
    autumnLeft: 0,
    autumnLimit: 0,
    digTime: 0,
    clock: 0,
    emptyDigs: 0,
    busy: 0,
    digAt: null,
    moveCd: 0,
    score: 0,
    time: 0,
    clearMargin: 0,
    failReason: '',
    banner: '',
    bannerTimer: 0,
    notice: '',
    noticeTimer: 0,
    helpOpen: false,
    paused: false,
    over: false,
  }
  makeLevel(s)
  return s
}

/**
 * 松鼠当前是否站在家格（老橡树树洞）上。
 * @param s - 游戏状态。
 * @returns 是否在家格。
 */
export function atHome(s: SquirrelState): boolean {
  return s.squirrel.x === s.home.x && s.squirrel.y === s.home.y
}

/**
 * 朝某方向移动一格：越界或撞树不做事；秋天走到散落坚果上且空手时自动拾取
 * （每次最多携带一颗，携带中踩过坚果不拾取）。水平移动同步朝向。
 * @param s - 游戏状态（就地修改）。
 * @param dir - 移动方向。
 * @returns 是否真的移动了。
 */
export function tryMove(s: SquirrelState, dir: Dir): boolean {
  let dx = 0
  let dy = 0
  if (dir === 'up') dy = -1
  else if (dir === 'down') dy = 1
  else if (dir === 'left') dx = -1
  else dx = 1
  const nx = s.squirrel.x + dx
  const ny = s.squirrel.y + dy
  if (nx < 0 || ny < 0 || nx >= s.cols || ny >= s.rows) return false
  const cell = s.grid[ny]![nx]!
  if (cell.kind === 'tree') return false
  s.squirrel.x = nx
  s.squirrel.y = ny
  if (dx !== 0) s.squirrel.face = dx === 1 ? 1 : -1
  if (readPhase(s) === 'autumn' && cell.nut && !s.squirrel.carrying) {
    cell.nut = false
    s.squirrel.carrying = true
    s.notice = '捡到一颗坚果，按空格埋下'
    s.noticeTimer = 1.6
  }
  return true
}

/**
 * 埋下携带的坚果：要求秋天阶段、手里有坚果，且脚下为无坚果无土堆的草地
 * （家格与树格不可埋）。成功后形成土堆并计分。
 * @param s - 游戏状态（就地修改）。
 * @returns 是否埋下成功。
 */
export function buryNut(s: SquirrelState): boolean {
  if (readPhase(s) !== 'autumn') return false
  if (!s.squirrel.carrying) {
    s.notice = '手里没有坚果可埋'
    s.noticeTimer = 1.4
    return false
  }
  const cell = s.grid[s.squirrel.y]![s.squirrel.x]!
  if (cell.kind !== 'grass' || cell.nut || cell.mound) {
    s.notice = '这格埋不了，换个地方'
    s.noticeTimer = 1.4
    return false
  }
  cell.mound = true
  s.squirrel.carrying = false
  s.buried += 1
  s.score += BURY_SCORE
  s.notice = '埋好了 ' + s.buried + '/' + s.quota
  s.noticeTimer = 1.4
  return true
}

/**
 * 开始挖掘脚下格子（仅冬天，挖掘中不可再挖/移动）：立即进入忙碌 digTime
 * 秒，结束时在开始格结算——有土堆则吃掉坚果回满饥饿，无土堆记一次空挖。
 * @param s - 游戏状态（就地修改）。
 * @returns 是否成功开始挖掘。
 */
export function startDig(s: SquirrelState): boolean {
  if (readPhase(s) !== 'winter') return false
  if (s.busy > 0) return false
  s.busy = s.digTime
  s.digAt = { x: s.squirrel.x, y: s.squirrel.y }
  return true
}

/** 挖掘结束结算：吃坚果或记空挖（内部使用）。 */
function resolveDig(s: SquirrelState): void {
  const at = s.digAt
  s.digAt = null
  if (at === null) return
  const cell = s.grid[at.y]![at.x]!
  if (cell.mound) {
    cell.mound = false
    s.eaten += 1
    s.hunger = s.hungerLimit
    s.score += EAT_SCORE + EAT_LEVEL_SCORE * s.level
    s.notice = '挖到坚果！吃掉回满体力 ' + s.eaten + '/' + s.target
    s.noticeTimer = 1.8
  } else {
    s.emptyDigs += 1
    s.notice = '空挖一格，白费 ' + s.digTime + ' 秒'
    s.noticeTimer = 1.4
  }
}

/** 入冬结算：清空散落坚果、重置饥饿、记录冬天目标；一颗未埋直接失败。 */
function enterWinter(s: SquirrelState): void {
  s.phase = 'winter'
  s.target = s.buried
  s.autumnLeft = 0
  for (const row of s.grid) {
    for (const cell of row) cell.nut = false
  }
  s.hunger = s.hungerLimit
  s.banner = '第 ' + (s.level + 1) + ' 关 · 冬天'
  s.bannerTimer = 2
  if (s.squirrel.carrying) {
    s.squirrel.carrying = false
    s.notice = '入冬了！手里的坚果掉进了雪里'
  } else {
    s.notice = '冬天来了：凭记忆挖回你的坚果'
  }
  s.noticeTimer = 2.4
  if (s.target <= 0) {
    s.phase = 'over'
    s.over = true
    s.failReason = 'nothing'
    s.notice = '一颗坚果都没埋下，没能过冬'
  }
}

/** 过关结算：加分（含记忆奖励）并进入下一关；最后一关完成则通关。 */
function levelClear(s: SquirrelState): void {
  s.clearMargin = s.clock
  s.score += CLEAR_SCORE + CLEAR_LEVEL_SCORE * s.level
  s.score += Math.max(0, MEMORY_BONUS - MEMORY_PENALTY * s.emptyDigs)
  s.level += 1
  s.notice = '过关！回家过冬喽'
  s.noticeTimer = 2
  if (s.level >= LEVEL_COUNT) {
    s.phase = 'win'
    s.over = true
    return
  }
  makeLevel(s)
}

/** 判负：记录失败原因。 */
function failOver(s: SquirrelState, reason: FailReason): void {
  s.phase = 'over'
  s.over = true
  s.failReason = reason
}

/**
 * 推进模拟一帧：时钟与计时器流逝；挖掘忙碌则倒计时并在结束时结算；否则
 * 处理移动（含拾取）与空格动作（秋天埋、冬天挖）；随后秋天做入冬判定、
 * 冬天做饥饿与到家过关判定；最后做总时钟超时判定。非对局阶段直接返回。
 * @param s - 游戏状态（就地修改）。
 * @param dt - 步长秒数。
 * @param input - 本帧输入。
 */
export function step(s: SquirrelState, dt: number, input: SquirrelInput): void {
  const phase = readPhase(s)
  if (phase !== 'autumn' && phase !== 'winter') return
  s.time += dt
  s.clock = Math.max(0, s.clock - dt)
  s.moveCd = Math.max(0, s.moveCd - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)

  if (s.busy > 0) {
    s.busy = Math.max(0, s.busy - dt)
    if (s.busy === 0) resolveDig(s)
  } else {
    if (input.move !== null && s.moveCd <= 0) {
      if (tryMove(s, input.move)) s.moveCd = MOVE_CD
    }
    if (input.act) {
      if (readPhase(s) === 'autumn') buryNut(s)
      else startDig(s)
    }
  }

  if (readPhase(s) === 'autumn') {
    s.autumnLeft = Math.max(0, s.autumnLeft - dt)
    if (s.autumnLeft <= 0 || s.buried >= s.quota) enterWinter(s)
  } else if (readPhase(s) === 'winter') {
    s.hunger = Math.max(0, s.hunger - dt)
    if (s.busy <= 0 && atHome(s) && s.eaten >= s.target) {
      levelClear(s)
    }
    if (readPhase(s) === 'winter' && s.hunger <= 0) failOver(s, 'starve')
  }

  const endPhase = readPhase(s)
  if (endPhase !== 'over' && endPhase !== 'win' && s.clock <= 0) failOver(s, 'timeout')
}
