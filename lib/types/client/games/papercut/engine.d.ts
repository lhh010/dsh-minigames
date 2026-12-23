/**
 * 剪纸纯逻辑:一张对折(或多折)的红纸,上面有虚线图案(半边轮廓)。玩家按住沿虚线剪:
 * 剪刀(鼠标)贴近当前待剪点即推进,偏离超过容差算「剪偏」——每剪偏一次掉一小块红纸(扣分
 * 且最终窗花缺一角);停顿太久松手(剪刀合上)需重新按住。剪完整条虚线后展开成对称窗花,
 * 按剪偏次数评分(0 次 = 完美)。每关限时,共 LEVEL_COUNT 关(图案更复杂、容差更窄)。
 * 所有随机来自注入 rng(mulberry32)。单位秒。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
/** 纸的区域(对折后的半张)。 */
export declare const PAPER: {
    readonly x: 100;
    readonly y: 60;
    readonly w: 220;
    readonly h: 280;
};
/** 折线 x(对称轴)。 */
export declare const FOLD_X: number;
/** 允许的最大剪偏次数(超过失败)。 */
export declare const MAX_MISSES = 5;
export type Phase = 'playing' | 'over' | 'win';
export interface Pt {
    x: number;
    y: number;
}
export interface CutState {
    rng: () => number;
    /** 虚线图案采样点(半边,x ≤ FOLD_X)。 */
    path: Pt[];
    /** 已剪到的下标。 */
    idx: number;
    /** 剪刀当前位置。 */
    cx: number;
    cy: number;
    /** 是否正在剪(按住)。 */
    cutting: boolean;
    /** 剪偏次数。 */
    misses: number;
    /** 停顿计时。 */
    stallT: number;
    time: number;
    limit: number;
    level: number;
    phase: Phase;
    over: boolean;
    score: number;
    /** 进入本关时的总分(重试本关时回滚到此值)。 */
    levelStartScore: number;
    /** 刚剪偏(闪红)。 */
    justMiss: number;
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
export declare function restartLevel(s: CutState, rng: () => number): CutState;
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: CutState): Phase;
/** 第 level 关(0 基)容差。 */
export declare function tolFor(level: number): number;
/** 第 level 关(0 基)时限秒数。 */
export declare function timeLimitFor(level: number): number;
/** 第 level 关(0 基)图案点数。 */
export declare function pointsFor(level: number): number;
/**
 * 生成半边窗花轮廓:从折线顶端出发,沿一条随机谐波曲线绕到底端回到折线——
 * 一条开口在折线上的闭合路径(起点/终点都在 FOLD_X 上)。
 */
export declare function buildPath(level: number, rng: () => number): Pt[];
export declare function createState(rng: () => number, level?: number): CutState;
/** 开始剪(按住):剪刀需在待剪点附近。 */
export declare function startCut(s: CutState, x: number, y: number): 'ok' | 'far' | 'none';
/** 松手。 */
export declare function stopCut(s: CutState): void;
/** 推进一帧。 */
export declare function step(s: CutState, dt: number, mx?: number, my?: number): void;
/** 评分等级(渲染用)。 */
export declare function gradeFor(misses: number): 'perfect' | 'good' | 'ok';
