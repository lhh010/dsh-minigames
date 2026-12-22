/**
 * 翻花绳纯逻辑(双人轮流):玩家与 AI 对手轮流在两人之间的绳上翻出花式,每次翻绳形变一次。
 * 每一关是一条「花式链」:从起手形(面条)开始,依次经过若干花式到达目标形(如渔网/埃菲尔
 * 铁塔)即过关。轮到玩家时屏幕显示目标形与动作序列,玩家按顺序输入;按对则翻到下一形,
 * 按错或超时绳子缠死(失败)。AI 轮次自动翻,展示它的动作(玩家可趁机记)。
 * 关卡越后链越长、动作序列越长、玩家回合限时越短。所有随机来自注入 rng。单位秒。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
/** 缠死前允许的失误次数。 */
export declare const MAX_LIVES = 3;
export type Phase = 'playing' | 'over' | 'win';
/** 动作:取 / 放 / 翻 / 转。 */
export type Move = 'pick' | 'drop' | 'flip' | 'twist';
/** 当前轮到谁:AI 示范 / 玩家操作 / 过关展示。 */
export type Turn = 'ai' | 'player' | 'cleared';
export declare const MOVE_NAMES: Record<Move, string>;
/** 一个花式(绳形 + 翻到它需要的动作)。 */
export interface Shape {
    /** 花式名。 */
    name: string;
    /** 绳形种子(渲染层据此画形)。 */
    seed: number;
    /** 从上一形翻到此形需要的动作序列。 */
    moves: Move[];
}
export interface CatState {
    rng: () => number;
    /** 本关花式链:链[0] 是起手形(无需动作),之后每个形需翻到。 */
    chain: Shape[];
    /** 当前所在形下标。 */
    si: number;
    /** 轮到谁。 */
    turn: Turn;
    /** AI 演示进度(当前高亮动作下标)与节奏。 */
    demoI: number;
    demoT: number;
    /** 玩家已正确输入的动作数。 */
    done: number;
    /** 玩家回合剩余秒数。 */
    clock: number;
    /** 剩余机会(翻错扣一,翻出一个形回一,上限 MAX_LIVES)。 */
    lives: number;
    /** 过关展示倒计时。 */
    clearT: number;
    time: number;
    limit: number;
    level: number;
    phase: Phase;
    over: boolean;
    score: number;
    notice: string;
    noticeTimer: number;
    banner: string;
    bannerTimer: number;
}
/** 花式名表(起手 → 目标)。 */
export declare const SHAPE_NAMES: readonly string[];
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: CatState): Phase;
/** 第 level 关(0 基)花式链长度(含起手形)。 */
export declare function chainFor(level: number): number;
/** 第 level 关(0 基)每次翻的动作数。 */
export declare function movesFor(level: number, rng: () => number): number;
/** 第 level 关(0 基)AI 演示每个动作的秒数。 */
export declare function demoStepFor(level: number): number;
/** 第 level 关(0 基)玩家回合限时秒数。 */
export declare function clockFor(level: number): number;
/** 生成一个动作序列(相邻不重复)。 */
export declare function makeMoves(level: number, rng: () => number): Move[];
/** 生成本关花式链。 */
export declare function makeChain(level: number, rng: () => number): Shape[];
export declare function createState(rng: () => number, level?: number): CatState;
/** 玩家输入一个动作(仅玩家回合有效)。 */
export declare function input(s: CatState, m: Move): 'ok' | 'wrong' | 'none';
/** 推进一帧。 */
export declare function step(s: CatState, dt: number): void;
