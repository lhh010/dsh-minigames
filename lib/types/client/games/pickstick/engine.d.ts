/**
 * 挑棍纯逻辑:一把细棍随机散落在桌面(位置 + 角度,相互交叠)。点击一根棍沿它的长轴
 * 把它抽走——抽取过程中棍子平移,若与任何其他未抽走的棍相交即「碰动」,该棍放回
 * 原处并扣一次机会;顺利抽出到桌外即收入。棍越细(短)越难抽,分越高。机会用完或
 * 时间到结束;把所有棍抽完过关,共 LEVEL_COUNT 关(棍更多、交叠更密、机会更少)。
 * 所有随机来自注入 rng(mulberry32)。坐标为桌面单位,角度弧度。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
/** 桌面矩形(棍中心活动范围)。 */
export declare const TABLE: {
    readonly x: 60;
    readonly y: 60;
    readonly w: 520;
    readonly h: 280;
};
/** 棍长。 */
export declare const STICK_LEN = 90;
/** 棍半径(碰撞判定用)。 */
export declare const STICK_R = 3;
/** 抽取速度(单位/秒)。 */
export declare const PULL_SPEED = 260;
/** 抽取判定:棍两端沿轴向各伸出此长度后视为已离桌。 */
/** 碰动一次扣的秒数。 */
export declare const BUMP_PENALTY = 3;
export declare const OFF_MARGIN = 60;
export type Phase = 'playing' | 'over' | 'win';
export interface Stick {
    id: number;
    /** 中心 x。 */
    x: number;
    /** 中心 y。 */
    y: number;
    /** 角度(弧度,棍长轴方向)。 */
    a: number;
    /** 原始中心(抽失败放回用)。 */
    ox: number;
    oy: number;
    /** 分值(短棍分高)。 */
    pts: number;
    /** 长度(0.6~1 倍 STICK_LEN)。 */
    len: number;
    /** 状态:在桌 / 抽取中 / 已收 / 刚碰动(闪)。 */
    st: 'idle' | 'pulling' | 'taken' | 'bumped';
    /** 抽取方向(±1,沿长轴)。 */
    dir: 1 | -1;
}
export interface PickState {
    rng: () => number;
    sticks: Stick[];
    /** 剩余机会(碰动扣 1)。 */
    chances: number;
    time: number;
    limit: number;
    level: number;
    phase: Phase;
    over: boolean;
    score: number;
    /** 进入本关时的总分(重试本关时回滚到此值)。 */
    levelStartScore: number;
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
export declare function restartLevel(s: PickState, rng: () => number): PickState;
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: PickState): Phase;
/** 第 level 关(0 基)棍数。 */
export declare function sticksFor(level: number): number;
/** 第 level 关(0 基)机会数。 */
export declare function chancesFor(level: number): number;
/** 第 level 关(0 基)时限秒数。 */
export declare function timeLimitFor(level: number): number;
/** 棍两端点。 */
export declare function ends(st: Stick): {
    ax: number;
    ay: number;
    bx: number;
    by: number;
};
/** 线段相交判定(含半径容差:把两线段各加粗 STICK_R)。 */
export declare function segsTouch(a: Stick, b: Stick): boolean;
/** 生成第 level 关的棍:随机散落,允许交叠,但不完全重合。 */
export declare function buildSticks(level: number, rng: () => number): Stick[];
export declare function createState(rng: () => number, level?: number): PickState;
/** 点选一根在桌上的棍开始抽取;dir 由点击点相对棍中心决定(从远端抽)。 */
export declare function pick(s: PickState, id: number, px: number, py: number): 'ok' | 'busy' | 'none';
/**
 * 判断棍 id 此刻能否沿 dir 干净抽出(不碰任何在桌上的棍)。用引擎 step 做完整模拟,
 * 是渲染层「可抽提示」与 bot 的共同依据。
 * @param s - 游戏状态。
 * @param id - 棍编号。
 * @param dir - 抽取方向。
 * @returns 能干净抽出返回 true。
 */
export declare function canPull(s: PickState, id: number, dir: 1 | -1): boolean;
/** 推进一帧:抽取中的棍沿轴平移,检测碰撞,离桌则收。 */
export declare function step(s: PickState, dt: number): void;
