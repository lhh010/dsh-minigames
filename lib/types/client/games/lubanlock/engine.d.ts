/**
 * 鲁班锁(孔明锁)纯逻辑:6 根木条互相咬合成一个十字立体。每根木条有一个「推出方向」
 * (沿它的长轴)和一个「咬合依赖」——它被另外几根卡住,只有当那些依赖全部被推出后它才能动。
 * 玩家点击一根木条尝试推出:若它此刻可动则推出(计步),否则提示被哪几根卡住。
 * 全部推出即解 Lock 成功;步数上限是最优解(= 6 步,每根一次)的 2 倍,用完失败。
 * 关卡越后依赖图越复杂(层数更多),共 LEVEL_COUNT 关。依赖图由 rng 生成,保证无环且有解。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
/** 木条数(固定 6,经典鲁班锁)。 */
export declare const BARS = 6;
export type Phase = 'playing' | 'over' | 'win';
export interface Bar {
    /** 编号 0..5。 */
    id: number;
    /** 咬合依赖:必须先推出的木条编号列表。 */
    deps: number[];
    /** 是否已推出。 */
    out: boolean;
    /** 推出方向(渲染用:'x' | 'y' | 'z')。 */
    axis: 'x' | 'y' | 'z';
    /** 在该轴上的位置序号(渲染用)。 */
    slot: number;
}
export interface LockState {
    rng: () => number;
    bars: Bar[];
    /** 已推出数。 */
    pushed: number;
    /** 已走步数(含失败尝试)。 */
    moves: number;
    /** 步数上限。 */
    limit: number;
    /** 剩余提示次数。 */
    hints: number;
    /** 提示高亮的木条(-1 无)与剩余秒数。 */
    hintBar: number;
    hintT: number;
    /** 刚推出的木条(展示动画,-1 无)。 */
    justOut: number;
    justOutT: number;
    level: number;
    phase: Phase;
    over: boolean;
    score: number;
    time: number;
    notice: string;
    noticeTimer: number;
    banner: string;
    bannerTimer: number;
}
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: LockState): Phase;
/** 第 level 关(0 基)提示次数。 */
export declare function hintsFor(level: number): number;
/** 第 level 关(0 基)步数上限。 */
export declare function limitFor(level: number): number;
/** 第 level 关(0 基)依赖图的层数(层越多越难看出顺序)。 */
export declare function layersFor(level: number): number;
/**
 * 生成本关木条:把 6 根分成 L 层,第 0 层无依赖(可先推出),第 k 层随机依赖第 k-1 层的
 * 1-2 根——依赖图无环且必有解。
 */
export declare function buildBars(level: number, rng: () => number): Bar[];
/** 第 k 根此刻能否推出(所有依赖都已推出)。 */
export declare function canPush(s: LockState, k: number): boolean;
/** 当前可推出的木条。 */
export declare function legalBars(s: LockState): number[];
/** 卡住第 k 根的、尚未推出的木条。 */
export declare function blockersOf(s: LockState, k: number): number[];
/** 最优下一步(提示):任一可推出的木条,优先推后续依赖它最多的那根。 */
export declare function bestMove(s: LockState): number;
export declare function createState(rng: () => number, level?: number): LockState;
/** 推出第 k 根。 */
export declare function push(s: LockState, k: number): 'ok' | 'blocked' | 'none';
export declare function useHint(s: LockState): 'ok' | 'none';
export declare function step(s: LockState, dt: number): void;
