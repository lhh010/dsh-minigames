/**
 * 九连环纯逻辑:9 个环套在一根剑柄上,每个环要么在柄上(1)要么解下(0)。按传统规则,
 * 只有第 1 环可以自由上下;第 k 环(k≥2)可操作当且仅当第 k-1 环在柄上且 k-2 及之前的环
 * 全部解下。目标:把 9 个环全部解下。经典解法需要 341 步——本作不是让玩家硬背,而是
 * 给出 n 环(关卡决定 3..9),每关有步数上限(最优解的 1.5 倍)与提示次数(高亮当前
 * 可操作的环,并标出最优下一步)。走错不惩罚,但步数用完失败。所有随机来自注入 rng。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
export type Phase = 'playing' | 'over' | 'win';
export interface RingState {
    rng: () => number;
    /** 环数 n。 */
    n: number;
    /** 各环状态:bits[k] = 1 表示第 k 环(1 基)在柄上。 */
    bits: number[];
    /** 已走步数。 */
    moves: number;
    /** 本关步数上限。 */
    limit: number;
    /** 剩余提示次数。 */
    hints: number;
    /** 提示高亮的环(1 基,-1 无),展示剩余秒数。 */
    hintRing: number;
    hintT: number;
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
export declare function restartLevel(s: RingState, rng: () => number): RingState;
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: RingState): Phase;
/** 第 level 关(0 基)环数:3,4,5,6,7(5/10/21/42/85 步)。9 环 341 步对人太苦,不进关卡。 */
export declare function ringsFor(level: number): number;
/** 第 level 关(0 基)提示次数。 */
export declare function hintsFor(level: number): number;
/** 第 level 关(0 基)步数上限 = 最优解的 1.5 倍(向上取整)。 */
export declare function limitFor(level: number): number;
/** 解 n 环的最少步数:n 奇数 (2^(n+1)−1)/3,n 偶数 (2^(n+1)−2)/3。3 环 5 步、9 环 341 步。 */
export declare function optimalMoves(n: number): number;
/** 第 k 环(1 基)此刻能否操作。 */
export declare function canToggle(s: RingState, k: number): boolean;
/** 当前所有可操作的环。 */
export declare function legalRings(s: RingState): number[];
/**
 * 最优下一步(用于提示):从当前状态 BFS 到全解下的最短路径的第一步。
 * n ≤ 9 时状态空间仅 512,直接搜索;九连环没有可靠的局部贪心规则。
 * @param s - 游戏状态。
 * @returns 最优操作的环号(1 基),已解完返回 -1。
 */
export declare function bestMove(s: RingState): number;
export declare function createState(rng: () => number, level?: number): RingState;
/** 操作第 k 环:合法则翻转并计步;非法则提示不计步。 */
export declare function toggle(s: RingState, k: number): 'ok' | 'illegal' | 'none';
/** 用一次提示:高亮最优下一步。 */
export declare function useHint(s: RingState): 'ok' | 'none';
/** 推进一帧。 */
export declare function step(s: RingState, dt: number): void;
