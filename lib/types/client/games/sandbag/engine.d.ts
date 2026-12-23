/**
 * 丢沙包纯逻辑:地上画着一排格子(横向 8 格),你站在其中一格。对面的小孩轮番扔沙包过来:
 * 沙包沿抛物线飞向某一格(有预警弧线),落地前你必须离开那一格(A/D 跳格),否则被砸中扣命。
 * 沙包落地后停在地上——在它停着时走过去捡起(J)可反向扔回:命中扔包的小孩得分(它也会躲)。
 * 每关限时内攒够分过关,共 LEVEL_COUNT 关(扔得更勤、飞得更快、小孩更会躲)。
 * 所有随机来自注入 rng(mulberry32)。单位秒。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
export declare const MAX_LIVES = 3;
/** 格子数。 */
export declare const CELLS = 8;
/** 格子区(屏幕坐标)。 */
export declare const CELL_X0 = 80;
export declare const CELL_W = 60;
export declare const CELL_Y = 290;
/** 沙包飞行时长(秒,从预警到落地)。 */
export declare const FLIGHT = 1.1;
/** 扔回飞行时长。 */
export declare const RETURN_FLIGHT = 0.6;
export type Phase = 'playing' | 'over' | 'win';
export type BagMode = 'flying' | 'landed' | 'returning' | 'gone';
export interface Bag {
    mode: BagMode;
    /** 目标格(0 基)或扔回目标。 */
    targetCell: number;
    /** 飞行进度 0..1。 */
    t: number;
    /** 当前屏幕位置(渲染读)。 */
    x: number;
    y: number;
}
export interface Kid {
    /** 对面小孩的水平位置 0..1。 */
    x: number;
    /** 躲闪计时。 */
    dodgeT: number;
    /** 是否被打中(本轮休息)。 */
    hit: boolean;
}
export interface BagState {
    rng: () => number;
    /** 玩家所在格。 */
    cell: number;
    /** 正在跳格的动画进度(-1 不在跳)。 */
    jumpT: number;
    /** 跳的来源格(动画用)。 */
    jumpFrom: number;
    lives: number;
    bag: Bag | null;
    /** 下一次扔包倒计时。 */
    throwT: number;
    /** 落地的沙包所在格(-1 无)。 */
    landedCell: number;
    kid: Kid;
    time: number;
    limit: number;
    target: number;
    score: number;
    /** 进入本关时的总分(重试本关时回滚到此值)。 */
    levelStartScore: number;
    level: number;
    phase: Phase;
    over: boolean;
    /** 被砸(闪红)。 */
    hitFlash: number;
    /** 扔回命中(闪金)。 */
    throwFlash: number;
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
export declare function restartLevel(s: BagState, rng: () => number): BagState;
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: BagState): Phase;
/** 第 level 关(0 基)两次扔包间隔(秒)。 */
export declare function throwGapFor(level: number): number;
/** 第 level 关(0 基)时限秒数。 */
export declare function timeLimitFor(level: number): number;
/** 第 level 关(0 基)目标分。 */
export declare function targetFor(level: number): number;
/** 第 level 关(0 基)小孩躲闪概率。 */
export declare function dodgeFor(level: number): number;
/** 沙包飞行时目标格的预警弧是否已显示完(进度 > 0.35 开始可判定)。 */
export declare function dangerWindow(s: BagState): boolean;
export declare function createState(rng: () => number, level?: number): BagState;
/** 跳到相邻格(dir = -1/+1)。 */
export declare function hop(s: BagState, dir: -1 | 1): 'ok' | 'edge' | 'none';
/** 捡起落地的沙包并扔回。 */
export declare function pickAndThrow(s: BagState): 'ok' | 'nothing' | 'none';
export declare function cellCenterX(cell: number): number;
/** 推进一帧。 */
export declare function step(s: BagState, dt: number): void;
