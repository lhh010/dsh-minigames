/**
 * 夜巡手电（Nightwatch）纯逻辑：9×7 黑暗货场网格，保安（玩家）逐格移动并持有
 * 朝向前方约 4 格的手电光锥；小偷从边缘出生、摸向箱子、扛起后逃回边缘。
 * 小偷在黑暗中移动，任一部分进入光锥即定住；定住时保安走上其格子或在
 * 相邻格按抓捕将其逮捕。带箱子逃走扣 1 命，丢 3 箱失败；抓光全部小偷过关，
 * 共 5 关（小偷更多更快、耗电更猛、墙更多）。手电开着耗电、关着充电，耗尽
 * 自动熄灭并需充到 BATTERY_MIN_ON 才能再开。全部随机来自注入的 mulberry32，
 * 无 DOM；同 seed + 同操作序列结果完全一致。
 */
/** 网格列数。 */
export declare const COLS = 9;
/** 网格行数。 */
export declare const ROWS = 7;
/** 手电光锥长度（格）；光锥为 90° 张角，横向偏移不超过前向距离。 */
export declare const CONE_RANGE = 4;
/** 总关卡数。 */
export declare const FINAL_LEVEL = 5;
/** 初始生命（即可被偷走的箱子数上限）。 */
export declare const START_LIVES = 3;
/** 电池容量。 */
export declare const BATTERY_MAX = 100;
/** 关灯时每秒回电量。 */
export declare const BATTERY_RECHARGE = 34;
/** 耗尽熄灭后再次开灯所需最低电量。 */
export declare const BATTERY_MIN_ON = 20;
/** 电量低于该值视为耗尽（显示为 0%，灯丝无法维持亮度）。 */
export declare const BATTERY_EMPTY = 1;
/** 逮捕一名小偷的得分。 */
export declare const ARREST_SCORE = 100;
/** 过关基础得分（另加 剩余生命 × 50）。 */
export declare const CLEAR_SCORE = 150;
/** 过关停留秒数，随后自动进入下一关。 */
export declare const CLEAR_S = 1.3;
/** 固定模拟步长（秒）。 */
export declare const STEP_S: number;
/** 保安出生列。 */
export declare const GUARD_X = 4;
/** 保安出生行。 */
export declare const GUARD_Y = 3;
/** 箱子离场地边缘至少这么多格（箱子堆放在货场中央，小偷来回路程更长）。 */
export declare const LOOT_MARGIN = 2;
/** 扛箱时小偷速度倍率。 */
export declare const CARRY_SLOW = 0.7;
/** 四向朝向。 */
export type Dir = 'up' | 'right' | 'down' | 'left';
/** 阶段：进行中 / 过关停留 / 全胜 / 失败。 */
export type Phase = 'playing' | 'clear' | 'win' | 'lose';
/** 格子坐标。 */
export interface Cell {
    x: number;
    y: number;
}
/** 保安：格子位置、朝向、手电开关、电量。 */
export interface Guard {
    x: number;
    y: number;
    dir: Dir;
    light: boolean;
    battery: number;
}
/** 小偷：当前格、到下一格的进度（0-1）、是否扛箱、是否被定住、寻箱或逃跑、剩余路径。 */
export interface Thief {
    id: number;
    x: number;
    y: number;
    prog: number;
    carrying: boolean;
    frozen: boolean;
    mode: 'seek' | 'flee';
    path: Cell[];
}
/** 箱子所在格。 */
export interface Loot {
    x: number;
    y: number;
}
/** 单关参数：小偷数、速度（格/秒）、耗电（每秒）、墙数、箱子数。 */
export interface LevelConfig {
    thieves: number;
    speed: number;
    drain: number;
    walls: number;
    loots: number;
}
/** 整局状态；walls 以 cellKey 编码。 */
export interface NightwatchState {
    rng: () => number;
    guard: Guard;
    thieves: Thief[];
    loots: Loot[];
    walls: Set<number>;
    level: number;
    lives: number;
    stolen: number;
    arrested: number;
    score: number;
    phase: Phase;
    phaseTimer: number;
    /** 电量耗尽后锁定，充到 BATTERY_MIN_ON 才解锁。 */
    locked: boolean;
}
/** 5 关递进表。 */
export declare const LEVELS: ReadonlyArray<LevelConfig>;
/** 四向单位向量。 */
export declare const DIR_VEC: Readonly<Record<Dir, Cell>>;
/** mulberry32：小型确定性 32 位 PRNG。
 * @param seed 种子（任意整数，内部取无符号 32 位）
 * @returns 返回 [0,1) 均匀随机数的函数
 */
export declare function mulberry32(seed: number): () => number;
/** 格子编码。
 * @param x 列
 * @param y 行
 * @returns 唯一整数键
 */
export declare function cellKey(x: number, y: number): number;
/** 是否在网格内。
 * @param x 列
 * @param y 行
 * @returns 在内返回 true
 */
export declare function inBounds(x: number, y: number): boolean;
/** 是否为边缘格。
 * @param x 列
 * @param y 行
 * @returns 边缘返回 true
 */
export declare function isEdge(x: number, y: number): boolean;
/** 读取阶段（避免同函数内原地修改后的类型窄化误判）。
 * @param s 状态
 * @returns 当前阶段
 */
export declare function readPhase(s: NightwatchState): Phase;
/** 手电当前是否发光。
 * @param s 状态
 * @returns 开灯且电量大于 0 返回 true
 */
export declare function lightOn(s: NightwatchState): boolean;
/** 某格是否处于光锥内（含墙壁遮挡）。
 * @param s 状态
 * @param x 列
 * @param y 行
 * @returns 被照到返回 true
 */
export declare function inCone(s: NightwatchState, x: number, y: number): boolean;
/** 从 from 到 to 的最短路径（不含起点）；不可达返回 null。
 * @param s 状态
 * @param from 起点
 * @param to 终点
 * @returns 路径格子序列或 null
 */
export declare function findPath(s: NightwatchState, from: Cell, to: Cell): Cell[] | null;
/** BFS 到最近边缘格的路径（不含起点）。
 * @param s 状态
 * @param from 起点
 * @returns 路径格子序列或 null
 */
export declare function findPathToEdge(s: NightwatchState, from: Cell): Cell[] | null;
/** 创建某一关的初始状态。
 * @param rng 注入的随机源
 * @param level 关卡（1-5，超出按 5 计）
 * @param lives 剩余生命，默认 START_LIVES
 * @param score 携带得分，默认 0
 * @returns 新状态
 */
export declare function createState(rng: () => number, level?: number, lives?: number, score?: number): NightwatchState;
/** 保安向 dir 走一格（不改变朝向）；目标格有定住的小偷则顺手逮捕。
 * @param s 状态
 * @param dir 移动方向
 * @returns moved 是否移动，arrested 是否逮捕
 */
export declare function moveGuard(s: NightwatchState, dir: Dir): {
    moved: boolean;
    arrested: boolean;
};
/** 让保安面向 dir。
 * @param s 状态
 * @param dir 目标朝向
 */
export declare function rotateGuard(s: NightwatchState, dir: Dir): void;
/** 顺时针或逆时针转 90°。
 * @param s 状态
 * @param way 'cw' 或 'ccw'
 */
export declare function rotateGuardBy(s: NightwatchState, way: 'cw' | 'ccw'): void;
/** 开 / 关手电；关灯后只有在未锁定（或电量 ≥ BATTERY_MIN_ON）时才能再开。
 * @param s 状态
 * @returns 开灯成功返回 true
 */
export declare function toggleLight(s: NightwatchState): boolean;
/** 逮捕相邻（含同格）且被定住的小偷。
 * @param s 状态
 * @returns 逮捕成功返回 true
 */
export declare function arrest(s: NightwatchState): boolean;
/** 推进模拟：电量充放、小偷定住判定与移动、拾箱 / 逃脱、过关停留计时。
 * @param s 状态
 * @param dt 步长（秒）
 */
export declare function step(s: NightwatchState, dt: number): void;
