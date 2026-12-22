/**
 * 翻花绳纯逻辑:两人(玩家与示范者)轮流翻绳。每个花式是一串动作(取/pick、放/drop、翻/flip、
 * 转/twist),示范者先演示一遍(动作逐个高亮),然后玩家按顺序复刻。按对前进,按错回退到
 * 当前花式开头并扣一次机会。限时内完成本关全部花式过关,共 LEVEL_COUNT 关(花式更长、
 * 演示更快、机会更少)。所有随机来自注入 rng(mulberry32)。单位秒。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
/** 总命数。 */
export declare const MAX_LIVES = 3;
export type Phase = 'playing' | 'over' | 'win';
/** 动作类型。 */
export type Move = 'pick' | 'drop' | 'flip' | 'twist';
/** 阶段:示范中 / 玩家操作中 / 花式完成展示。 */
export type Stage = 'demo' | 'play' | 'done';
export declare const MOVE_NAMES: Record<Move, string>;
/** 一个花式:名字 + 动作序列。 */
export interface Trick {
    name: string;
    moves: Move[];
}
export interface CatState {
    rng: () => number;
    /** 本关花式列表。 */
    tricks: Trick[];
    /** 当前花式下标。 */
    ti: number;
    /** 阶段。 */
    stage: Stage;
    /** 示范中当前高亮的动作下标。 */
    demoI: number;
    /** 示范动作切换倒计时。 */
    demoT: number;
    /** 玩家已正确输入的动作数。 */
    done: number;
    /** 完成展示倒计时。 */
    doneT: number;
    lives: number;
    time: number;
    limit: number;
    level: number;
    phase: Phase;
    over: boolean;
    score: number;
    /** 本关已完成花式数。 */
    cleared: number;
    notice: string;
    noticeTimer: number;
    banner: string;
    bannerTimer: number;
}
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: CatState): Phase;
/** 第 level 关(0 基)花式数。 */
export declare function tricksFor(level: number): number;
/** 第 level 关(0 基)每个花式的动作数(有随机浮动)。 */
export declare function movesFor(level: number, rng: () => number): number;
/** 第 level 关(0 基)示范每个动作的秒数。 */
export declare function demoStepFor(level: number): number;
/** 第 level 关(0 基)时限秒数。 */
export declare function timeLimitFor(level: number): number;
/** 生成一个花式:随机动作序列(相邻不重复,避免无意义连按)。 */
export declare function makeTrick(level: number, rng: () => number, idx: number): Trick;
export declare function createState(rng: () => number, level?: number): CatState;
/** 玩家输入一个动作(仅在 play 阶段有效)。 */
export declare function input(s: CatState, m: Move): 'ok' | 'wrong' | 'none';
/** 推进一帧:示范推进、完成展示、下一花式、过关、时限。 */
export declare function step(s: CatState, dt: number): void;
