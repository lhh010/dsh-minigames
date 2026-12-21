/**
 * 鲑鱼洄游纯逻辑:河流把鲑鱼持续往下游(左)推;按住逆流冲刺(耗体力),松开漂流
 * (体力缓慢恢复但会丢失地)。回水湾里水流不推、体力恢复更快——歇脚处。瀑布处
 * 需要足够上冲速度并在跃起窗口内按键才能越过;失败被冲回上一个回水湾。熊站在
 * 岸边,挥爪前有预警弧——命中扣一命并在上一个回水湾复活。在时限内到达最右的
 * 产卵场过关,共 LEVEL_COUNT 关。所有随机来自注入 rng(mulberry32)。单位秒。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
export declare const MAX_LIVES = 3;
/** 河流长度(逻辑 x 单位)。 */
export declare const RIVER_LEN = 2400;
/** 冲刺速度(x 单位/秒)。 */
export declare const THRUST_V = 110;
/** 水流下推速度(按关卡)。 */
export declare function currentFor(level: number): number;
/** 冲刺体力消耗(每秒)。 */
export declare function thrustDrainFor(level: number): number;
/** 漂流体力恢复(每秒);回水湾内翻倍。 */
export declare const REST_RATE = 16;
/** 越过瀑布所需的最小上冲速度。 */
export declare const LEAP_MIN_V = 60;
/** 跃起窗口半宽(x 单位):距瀑布 |dx| ≤ 此值时可按跃。 */
export declare function leapWindowFor(level: number): number;
/** 熊挥爪预警到落爪的秒数。 */
export declare const BEAR_WARN = 1;
/** 熊挥爪弧半径(y 单位)。 */
export declare const BEAR_R = 44;
/** 熊两次挥爪间隔秒数。 */
export declare const BEAR_PERIOD = 3.2;
/** 时限秒数(按关卡)。 */
export declare function timeLimitFor(level: number): number;
export type Phase = 'playing' | 'over' | 'win';
/** 一个回水湾:[x0, x1] 区间,在河岸一侧(y 中心)。 */
export interface Eddy {
    x0: number;
    x1: number;
    y: number;
}
/** 一道瀑布。 */
export interface Falls {
    x: number;
}
/** 一头熊:x 位置、y(岸侧)、挥爪计时。 */
export interface Bear {
    x: number;
    y: number;
    timer: number;
}
export interface SalmonState {
    rng: () => number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    stamina: number;
    thrusting: boolean;
    /** 力竭锁定剩余秒数(期间 setThrust 开启无效)。 */
    tired: number;
    leaping: boolean;
    leapT: number;
    eddies: Eddy[];
    falls: Falls[];
    bears: Bear[];
    lives: number;
    time: number;
    limit: number;
    level: number;
    phase: Phase;
    over: boolean;
    score: number;
    lastEddy: number;
    notice: string;
    noticeTimer: number;
    banner: string;
    bannerTimer: number;
}
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: SalmonState): Phase;
/** 是否在任一回水湾内。 */
export declare function inEddy(s: SalmonState): Eddy | null;
/** 生成第 level 关(0 基)的河流布局。 */
export declare function buildLevel(level: number, rng: () => number): Pick<SalmonState, 'eddies' | 'falls' | 'bears'>;
export declare function createState(rng: () => number, level?: number): SalmonState;
/** 按住/松开冲刺。 */
export declare function setThrust(s: SalmonState, on: boolean): void;
/** 跃过瀑布:需在窗口内且有足够上冲速度。 */
export declare function leap(s: SalmonState): 'ok' | 'fail' | 'none';
/** 推进一帧。 */
export declare function step(s: SalmonState, dt: number): void;
