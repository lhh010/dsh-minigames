/**
 * 舞狮纯逻辑:一排高低不一的梅花桩,狮子有前腿与后腿各站一桩(后腿在后)。鼓点
 * 按节拍敲响——F 让前腿向前迈一桩,J 让后腿向前迈一桩,但只在拍点窗口内才踩稳;
 * 脱拍迈步会绊一下(掉质量并短暂锁住)。有的桩位是缺口:迈步进缺口会被拒绝,
 * 必须在拍点上按跳(空格)让两腿一起跳过 2 桩。跳到高处可采到悬着的生菜(采青)加分。
 * 连续三次绊或跳进缺口会摔狮(扣一头,回上一个稳桩对)。限时走到最后一桩过关,
 * 共 LEVEL_COUNT 关。所有随机来自注入 rng(mulberry32)。单位秒。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
export declare const MAX_HEADS = 3;
/** 桩数。 */
export declare const POLES = 18;
/** 最多连续绊几次摔狮。 */
export declare const STUMBLE_LIMIT = 3;
/** 第 level 关(0 基)鼓点周期秒数。 */
export declare function beatFor(level: number): number;
/** 第 level 关(0 基)拍点窗口半宽(占周期比例)。 */
export declare function beatWindowFor(level: number): number;
/** 第 level 关(0 基)缺口数。 */
export declare function gapsFor(level: number): number;
/** 第 level 关(0 基)时限秒数。 */
export declare function timeLimitFor(level: number): number;
export type Phase = 'playing' | 'over' | 'win';
export type Leg = 'front' | 'rear';
/** 一根桩:高度(0 基层级,越大越高)与是否有缺口。 */
export interface Pole {
    /** 高度层级。 */
    h: number;
    /** 是否缺口(无桩)。 */
    gap: boolean;
    /** 是否悬着生菜。 */
    lettuce: boolean;
}
export interface LionState {
    rng: () => number;
    poles: Pole[];
    front: number;
    rear: number;
    /** 距下一次拍点秒数(从 beatFor 递减到 0 后重置)。 */
    beatT: number;
    /** 连续脱拍次数(踩稳清零)。 */
    stumble: number;
    /** 绊住锁定剩余秒数。 */
    lock: number;
    heads: number;
    time: number;
    limit: number;
    level: number;
    phase: Phase;
    over: boolean;
    score: number;
    /** 进入本关时的总分(重试本关时回滚到此值)。 */
    levelStartScore: number;
    /** 本关已采生菜数。 */
    picked: number;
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
export declare function restartLevel(s: LionState, rng: () => number): LionState;
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: LionState): Phase;
/** 生成第 level 关的桩列:高度起伏、缺口不连续且不在首尾、高处生菜。 */
export declare function buildPoles(level: number, rng: () => number): Pole[];
export declare function createState(rng: () => number, level?: number): LionState;
/** 当前是否在拍点窗口内(beatT 离 0 或离周期足够近)。 */
export declare function inBeat(s: LionState): boolean;
/** 迈步:前腿(F)或后腿(J)向前一桩。 */
export declare function stepLeg(s: LionState, leg: Leg): 'ok' | 'offbeat' | 'gap' | 'locked' | 'none';
/** 跳:两腿一起向前跳 2 桩,需在拍点上。 */
export declare function jump(s: LionState): 'ok' | 'offbeat' | 'none';
/** 推进一帧:鼓点、锁定、时限。 */
export declare function step(s: LionState, dt: number): void;
