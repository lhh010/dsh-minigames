/**
 * 糖画纯逻辑:一块石板上有一条目标图案(由若干段贝塞尔/折线组成的轮廓,起点带箭头)。
 * 玩家按住鼠标/空格从起点出发沿图案浇糖:糖浆流量随按压持续而稳定,移动速度决定糖丝粗细
 * (慢粗快细,超出「适中区间」扣质量);偏离轨迹超过容差即「浇出界」;松手或停顿太久(糖冷却)
 * 会断丝,需从断点重新按压续上(每关允许断 2 次)。画完整条图案且质量达标过关,
 * 共 LEVEL_COUNT 关(图案更长、容差更窄、速度区间更严)。所有随机来自注入 rng。单位秒。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
/** 石板区域。 */
export declare const PLATE: {
    readonly x: 120;
    readonly y: 60;
    readonly w: 400;
    readonly h: 280;
};
/** 允许断丝次数。 */
export declare const MAX_BREAKS = 2;
/** 适中的移动速度区间(单位/秒):在此区间糖丝粗细合格。 */
export declare const SPEED_LO = 140;
export declare const SPEED_HI = 260;
/** 停顿多久算冷却断丝(秒)。 */
export declare const STALL_LIMIT = 0.6;
export type Phase = 'playing' | 'over' | 'win';
/** 图案的一个采样点(折线)。 */
export interface Pt {
    x: number;
    y: number;
}
export interface SugarState {
    rng: () => number;
    /** 目标图案的折线采样点(等距)。 */
    path: Pt[];
    /** 已浇到的路径下标。 */
    idx: number;
    /** 糖勺当前位置(逻辑坐标)。 */
    cx: number;
    cy: number;
    /** 是否正在浇(按住)。 */
    pouring: boolean;
    /** 本段连续合格长度(累计质量)。 */
    quality: number;
    /** 已浇的总点数(计分用)。 */
    drawn: number;
    /** 已断丝次数。 */
    breaks: number;
    /** 停顿计时(冷却)。 */
    stallT: number;
    time: number;
    limit: number;
    level: number;
    phase: Phase;
    over: boolean;
    score: number;
    /** 进入本关时的总分(重试本关时回滚到此值)。 */
    levelStartScore: number;
    /** 最近一次浇出的糖丝粗细(0 细 .. 1 粗,渲染用)。 */
    thick: number;
    /** 是否刚断丝(闪红)。 */
    justBroke: number;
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
export declare function restartLevel(s: SugarState, rng: () => number): SugarState;
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: SugarState): Phase;
/** 第 level 关(0 基)轨迹容差(偏离多少算出界)。 */
export declare function tolFor(level: number): number;
/** 第 level 关(0 基)时限秒数。 */
export declare function timeLimitFor(level: number): number;
/** 第 level 关(0 基)图案点数。 */
export declare function pointsFor(level: number): number;
/**
 * 生成一条闭合的「糖画」轮廓:由 3-5 个随机谐波叠加的平滑闭合曲线(像蝴蝶/兔子等剪影),
 * 在石板内等距采样。
 */
export declare function buildPath(level: number, rng: () => number): Pt[];
export declare function createState(rng: () => number, level?: number): SugarState;
/** 开始浇(按住)。只有勺子在「当前待浇点」附近才能按住开始。 */
export declare function startPour(s: SugarState, x: number, y: number): 'ok' | 'far' | 'none';
/** 松手:断丝(计一次)。 */
export declare function stopPour(s: SugarState): 'ok' | 'none';
/**
 * 推进一帧。moveX/moveY 为当前鼠标位置(只在 pouring 时生效)。
 */
export declare function step(s: SugarState, dt: number, moveX?: number, moveY?: number): void;
