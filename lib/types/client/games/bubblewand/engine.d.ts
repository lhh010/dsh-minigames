/**
 * 吹泡泡纯逻辑:按住吹气,泡泡从最小逐渐变大(吹太久自己破);松手后泡泡脱离吹管,
 * 受浮力上升、侧风横飘、逐渐缩小(泄漏)。泡泡飘过场地右侧的「目标圈」得分——越大的泡泡
 * 分越高,穿过小圈额外加分;碰到荆棘或缩到最小即破(不扣命,只是这一泡白吹)。
 * 每关限时吹够目标分过关,共 LEVEL_COUNT 关(风更乱、荆棘更多、目标更高)。
 * 所有随机来自注入 rng(mulberry32)。单位秒。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
/** 吹管位置(泡泡起点)。 */
export declare const WAND_X = 80;
export declare const WAND_Y = 280;
/** 泡泡半径范围。 */
export declare const R_MIN = 6;
export declare const R_MAX = 40;
/** 吹大速度(半径/秒)。 */
export declare const GROW = 22;
/** 泄漏速度(半径/秒)。 */
export declare const LEAK = 3;
/** 浮力(上升速度)。 */
export declare const RISE = 55;
/**
 * 松手时的初速度(朝瞄准方向)。实测 170 + 阻尼 0.55 时泡泡只飞到 x≈355 就被浮力拉出顶,
 * 够不到右侧的圈;调到 260 / 0.3,瞄准直线在前 1.5 秒基本可信,之后才受浮力与风影响。
 */
export declare const LAUNCH_SPEED = 260;
/** 空气阻尼(初速度每秒衰减比例)。 */
export declare const DRAG = 0.3;
/** 横飘系数(风 × 系数 = 横向速度)。 */
export declare const WIND_FACTOR = 2.2;
export type Phase = 'playing' | 'over' | 'win';
export interface Bubble {
    x: number;
    y: number;
    /** 水平 / 竖直初速度(松手时朝瞄准方向)。 */
    vx: number;
    vy: number;
    /** 当前半径。 */
    r: number;
    /** 出生半径(分值依据)。 */
    r0: number;
    alive: boolean;
    /** 是否已计过分(穿过目标圈)。 */
    scored: boolean;
}
export interface Thorn {
    x: number;
    y: number;
    /** 荆棘半高(竖直方向)。 */
    h: number;
}
export interface Ring {
    x: number;
    y: number;
    /** 圈内径(泡泡 r ≤ 此值才能穿)。 */
    r: number;
    bonus: number;
    /** 是否已穿过。 */
    hit: boolean;
}
export interface BubbleState {
    rng: () => number;
    /** 正在吹的泡泡(null = 没在吹)。 */
    blowing: Bubble | null;
    /** 飞行中的泡泡。 */
    bubbles: Bubble[];
    /** 荆棘。 */
    thorns: Thorn[];
    /** 目标圈。 */
    rings: Ring[];
    /** 当前风(横向,-1..1)。 */
    wind: number;
    /** 变风倒计时。 */
    windT: number;
    time: number;
    limit: number;
    target: number;
    score: number;
    /** 进入本关时的总分(重试本关时回滚到此值)。 */
    levelStartScore: number;
    level: number;
    phase: Phase;
    over: boolean;
    /** 泡破特效(渲染层读)。 */
    pops: {
        x: number;
        y: number;
        r: number;
        t: number;
    }[];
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
export declare function restartLevel(s: BubbleState, rng: () => number): BubbleState;
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: BubbleState): Phase;
/** 第 level 关(0 基)时限秒数。 */
export declare function timeLimitFor(level: number): number;
/** 第 level 关(0 基)目标分。 */
export declare function targetFor(level: number): number;
/** 第 level 关(0 基)荆棘数。 */
export declare function thornsFor(level: number): number;
/** 第 level 关(0 基)风绝对值上限。 */
export declare function windMaxFor(level: number): number;
/** 生成本关布局:目标圈(3 个,右侧)与荆棘。 */
export declare function buildLayout(level: number, rng: () => number): {
    rings: Ring[];
    thorns: Thorn[];
};
/**
 * 荆棘周围需要留空的走廊半宽:泡泡最大半径 + 荆棘半高 + 余量。
 * 布局生成与 bot 选圈共用此函数,保证「布局认为可走」= 「实际能飞过」。
 * @param thornH - 荆棘半高。
 * @returns 走廊半宽(逻辑单位)。
 */
export declare function corridorHalf(thornH: number): number;
export declare function createState(rng: () => number, level?: number): BubbleState;
/** 按下:开始吹。 */
export declare function startBlow(s: BubbleState): 'ok' | 'none';
/**
 * 松开:泡泡脱离吹管,朝瞄准点(aimX, aimY)飞出。
 * @param s - 游戏状态。
 * @param aimX - 瞄准点逻辑 x。
 * @param aimY - 瞄准点逻辑 y。
 * @returns 松手成功返回 'ok'。
 */
export declare function release(s: BubbleState, aimX: number, aimY: number): 'ok' | 'none';
/** 推进一帧。 */
export declare function step(s: BubbleState, dt: number): void;
