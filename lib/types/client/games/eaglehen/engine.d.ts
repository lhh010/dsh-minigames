/**
 * 老鹰捉小鸡纯逻辑:玩家是母鸡(鼠标控制位置),身后拖着一串小鸡(链式跟随)。老鹰绕场
 * 盘旋,间歇性扑向队尾——它总想绕到母鸡身后。母鸡的「面向」由移动方向决定:老鹰扑来时
 * 若母鸡面向它(朝向夹角 < 阈值)则被挡开(扣鹰一点体力);若从背后或侧面扑到小鸡,
 * 叼走一只(扣命)。小鸡按距离母鸡的远近排序,被叼走后队伍缩短。撑过本关时长过关,
 * 共 LEVEL_COUNT 关(鹰更快、扑得更勤、小鸡更多)。所有随机来自注入 rng。单位秒。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
/** 场地(草地)。 */
export declare const FIELD: {
    readonly x: 40;
    readonly y: 54;
    readonly w: 560;
    readonly h: 286;
};
/** 总命数(= 初始小鸡数)。 */
export declare const CHICKS = 5;
/** 小鸡间距。 */
export declare const CHICK_GAP = 22;
/** 母鸡速度上限(单位/秒,由鼠标驱动实际不限,这里只影响朝向平滑)。 */
export declare const HEN_SPEED = 240;
/** 老鹰盘旋半径与扑击速度。 */
export declare const HAWK_ORBIT = 220;
export declare const HAWK_DIVE = 170;
/** 格挡成功的朝向夹角阈值(弧度)。 */
export declare const BLOCK_ANGLE = 1.1;
export type Phase = 'playing' | 'over' | 'win';
/** 老鹰状态。 */
export type HawkMode = 'orbit' | 'dive' | 'retreat';
export interface Chick {
    x: number;
    y: number;
}
export interface HenState {
    rng: () => number;
    /** 母鸡位置与朝向(弧度,平滑跟随移动方向)。 */
    hx: number;
    hy: number;
    facing: number;
    /** 上帧位置(算速度)。 */
    px: number;
    py: number;
    chicks: Chick[];
    /** 老鹰。 */
    ax: number;
    ay: number;
    /** 盘旋相位。 */
    orbitA: number;
    mode: HawkMode;
    /** 模式计时。 */
    modeT: number;
    /** 扑击目标点。 */
    tx: number;
    ty: number;
    /** 鹰体力(格挡扣,归零退回盘旋并加分)。 */
    stamina: number;
    time: number;
    /** 本关需撑过的秒数。 */
    limit: number;
    level: number;
    phase: Phase;
    over: boolean;
    score: number;
    /** 进入本关时的总分(重试本关时回滚到此值)。 */
    levelStartScore: number;
    /** 格挡成功(闪金)。 */
    blockFlash: number;
    /** 叼走(闪红)。 */
    hitFlash: number;
    notice: string;
    noticeTimer: number;
    banner: string;
    bannerTimer: number;
}
/**
 * 重试本关:用新种子重建本关,分数回滚到进关时的值。
 * @param s - 当前状态。
 * @param rng - 新种子。
 * @returns 重试后的状态。
 */
export declare function restartLevel(s: HenState, rng: () => number): HenState;
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: HenState): Phase;
/** 第 level 关(0 基)需撑过的秒数。 */
export declare function timeLimitFor(level: number): number;
/** 第 level 关(0 基)老鹰盘旋多久扑一次(秒)。 */
export declare function orbitFor(level: number): number;
/** 第 level 关(0 基)老鹰扑击速度。 */
export declare function diveFor(level: number): number;
/** 第 level 关(0 基)老鹰体力(格挡几次才退)。 */
export declare function staminaFor(level: number): number;
export declare function createState(rng: () => number, level?: number): HenState;
/** 玩家移动母鸡到 (x, y)(鼠标)。 */
export declare function moveHen(s: HenState, x: number, y: number): void;
/** 推进一帧。 */
export declare function step(s: HenState, dt: number): void;
