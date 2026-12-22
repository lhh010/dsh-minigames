/**
 * 打水漂纯逻辑:侧视湖面。按住蓄力(力度摆动条),鼠标上下定入水角(5°..40°),松手掷出
 * 石片。石片抛体下落,触水时按入水角与速度决定「弹起」还是「沉没」:入水角小且速度够
 * 就弹起(每次弹起损耗能量,水平速度衰减),否则沉。弹跳次数即本掷得分,弹得越远
 * 加分越多。一阵阵侧风(提前播报)影响水平飞行。每轮 N 掷,总分达标过关,共 LEVEL_COUNT 关
 * (目标更高、风更乱、石片更重弹得更低)。所有随机来自注入 rng(mulberry32)。单位秒。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
/** 河面横向总长(世界坐标):相机跟随石片,画面只是一扇窗。 */
export declare const RIVER_LEN = 2600;
export declare const LEVEL_COUNT = 5;
/** 水面 y(逻辑坐标)。 */
export declare const WATER_Y = 300;
/** 出手点。 */
export declare const THROW_X = 70;
export declare const THROW_Y = 270;
/** 最小/最大入水角(弧度)。 */
export declare const ANGLE_MIN: number;
export declare const ANGLE_MAX: number;
/** 最小/最大出手速度。 */
export declare const SPEED_MIN = 380;
export declare const SPEED_MAX = 620;
/** 重力。 */
export declare const GRAVITY = 520;
/** 每次弹起的速度保留比例。 */
export declare const BOUNCE_KEEP = 0.72;
/** 入水角小于此值才可能弹起(弧度)。 */
export declare const BOUNCE_MAX_ANGLE: number;
/** 弹起所需的最小速度。 */
export declare const BOUNCE_MIN_SPEED = 120;
/** 石片半径。 */
export declare const STONE_R = 5;
export type Phase = 'playing' | 'over' | 'win';
export interface StoneState {
    rng: () => number;
    /** 力度 0..1(按住时摆动)。 */
    power: number;
    /** 按住蓄力中。 */
    charging: boolean;
    /** 入水角(弧度)。 */
    angle: number;
    /** 飞行中的石片( null = 不在空中)。 */
    stone: {
        x: number;
        y: number;
        vx: number;
        vy: number;
    } | null;
    /** 本掷已弹跳次数。 */
    bounces: number;
    /** 本掷最大飞行距离。 */
    dist: number;
    /** 侧风(水平加速度,正为顺流)。 */
    wind: number;
    /** 下一次变风倒计时。 */
    windT: number;
    /** 本轮剩余掷数。 */
    throws: number;
    /** 本关目标分。 */
    target: number;
    /** 本关累计分。 */
    score: number;
    /** 总分。 */
    total: number;
    level: number;
    phase: Phase;
    over: boolean;
    /** 累计模拟秒数。 */
    time: number;
    /** 本关时限。 */
    limit: number;
    /** 最后一掷结果文案。 */
    lastResult: string;
    /** 结果展示剩余秒数。 */
    resultT: number;
    notice: string;
    noticeTimer: number;
    banner: string;
    bannerTimer: number;
}
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: StoneState): Phase;
/** 第 level 关(0 基)每轮掷数。 */
export declare function throwsFor(level: number): number;
/** 第 level 关(0 基)目标分。 */
export declare function targetFor(level: number): number;
/** 第 level 关(0 基)时限秒数。 */
export declare function timeLimitFor(level: number): number;
/** 第 level 关(0 基)侧风绝对值上限。 */
export declare function windMaxFor(level: number): number;
/** 第 level 关(0 基)弹起速度保留(越往后越低,弹得越少)。 */
export declare function bounceKeepFor(level: number): number;
export declare function createState(rng: () => number, level?: number): StoneState;
/** 按住 / 松开蓄力。松开时掷出。 */
export declare function setCharge(s: StoneState, on: boolean): 'start' | 'throw' | 'none';
/** 设定入水角(弧度,钳制到合法区间)。 */
export declare function setAngle(s: StoneState, rad: number): void;
/** 以出手点为参照,把鼠标位置换算为入水角(箭指向鼠标)。 */
export declare function aimAt(s: StoneState, x: number, y: number): void;
/** 当前力度摆动值(按住时随时间在 0..1 来回)。 */
export declare function powerAt(t: number): number;
/** 推进一帧。 */
export declare function step(s: StoneState, dt: number): void;
