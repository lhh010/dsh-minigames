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
    /** 进入本关时的总分(重试本关时回滚到此值)。 */
    levelStartScore: number;
    time: number;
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
export declare function restartLevel(s: LockState, rng: () => number): LockState;
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: LockState): Phase;
/** 第 level 关(0 基)提示次数。 */
export declare function hintsFor(level: number): number;
/** 第 level 关(0 基)步数上限。 */
export declare function limitFor(level: number): number;
/**
 * 生成木条:真实鲁班锁几何——6 根在中心交叉(2 根沿 x 横放、2 根沿 y 竖放、2 根沿 z 叠在中间),
 * 每根的依赖 = 在中心与它交叉、且压在它上面的木条。谁压谁由 rng 决定(每关不同),
 * 但依赖关系与渲染几何严格一致:只有真的交叉接触的木条才可能互相卡住。
 *
 * 几何约定(id → 轴/槽):
 *   0 = x 轴 slot 0(上横)   1 = x 轴 slot 1(下横)
 *   2 = y 轴 slot 0(左竖)   3 = y 轴 slot 1(右竖)
 *   4 = z 轴 slot 0(中叠上) 5 = z 轴 slot 1(中叠下)
 * x 与 y 两两交叉;x/y 都从 z 的凹槽穿过,所以 z 与所有 x/y 交叉;同轴不交叉(不互相卡)。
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
