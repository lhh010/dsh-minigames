/**
 * Climb 纯逻辑引擎：程序化岩壁生成、双手交替抓点、体力消耗与登顶判定。
 * 不依赖 DOM / canvas；所有随机性来自注入的 mulberry32，保证测试可复现。
 */
/** 岩点类型：大把手（省力）、浅袋（微回复）、指点（高消耗）。 */
export type HoldType = 'jug' | 'pocket' | 'crimp';
/** 一个岩点：世界坐标（y 向上，起点约 70）加类型与是否顶点。 */
export interface Hold {
    id: number;
    x: number;
    y: number;
    type: HoldType;
    /** 是否为该面墙的登顶岩点。 */
    summit: boolean;
}
/** 一面墙：高度与全部岩点（纯数据表）。 */
export interface Wall {
    id: number;
    level: number;
    height: number;
    holds: Hold[];
}
/** 游戏阶段：攀爬 / 登顶坚持 / 胜利 / 坠落。 */
export type Phase = 'climb' | 'summit' | 'win' | 'fall';
/** 完整游戏状态；wallId 与 walls[level-1].id 一致。 */
export interface ClimbState {
    /** 三面墙（创建时一次性生成，换墙无需再注入随机源）。 */
    walls: Wall[];
    wallId: number;
    level: number;
    phase: Phase;
    /** 双手当前所在岩点 id（下标 0/1 为左右手）。 */
    hands: [number, number];
    /** 体力 0..100，耗尽即坠落。 */
    stamina: number;
    /** 登顶坚持已经过的毫秒数。 */
    summitMs: number;
    over: boolean;
    score: number;
    /** 本面墙达到的最高 y。 */
    maxY: number;
    /** 已完成墙壁折算的分值基数（保证分数单调不减）。 */
    baseY: number;
    /** 相机高度（渲染用，纯函数推导）。 */
    camY: number;
}
/** 逻辑画布尺寸（渲染与命中测试共用）。 */
export declare const VIEW_W = 480;
export declare const VIEW_H = 600;
/** 岩点横向分布范围。 */
export declare const WALL_X0 = 130;
export declare const WALL_X1 = 410;
/** 单手可达半径：换手目标与松手前岩点的距离上限。 */
export declare const REACH = 118;
/** 体力上限。 */
export declare const STAMINA_MAX = 100;
/** 登顶坚持时长（毫秒）。 */
export declare const SUMMIT_MS = 2000;
/** 每只手挂在各类型岩点上的每秒体力消耗。 */
export declare const HAND_COST: Record<HoldType, number>;
/** 双手并到同一个大把手/浅袋上时（脚踩稳）的每秒恢复量。 */
export declare const REST_RATE = 6;
/** 登顶坚持阶段的每秒消耗。 */
export declare const SUMMIT_DRAIN = 5;
/** 每次换抓的动作体力成本(无论目标类型):无脑速点会在数秒内烧干体力坠落,*/
/** 换手节奏与好把手休息因此成为真实权衡。 */
export declare const SWAP_COST = 4;
/** 每关参数：墙更高、岩点更稀。 */
interface LevelCfg {
    height: number;
    stepMin: number;
    stepMax: number;
    bandHolds: number;
}
/** 三关配置（只读导出，测试检查难度曲线）。 */
export declare const LEVELS: readonly LevelCfg[];
/**
 * mulberry32 伪随机数生成器（注入式，测试可复现）。
 * @param seed - 32 位种子。
 * @returns 返回 [0, 1) 随机数的函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 两个岩点的欧氏距离。
 * @param a - 岩点甲。
 * @param b - 岩点乙。
 * @returns 距离（世界单位）。
 */
export declare function holdDist(a: Hold, b: Hold): number;
/**
 * 取当前墙。
 * @param state - 游戏状态。
 * @returns 当前关卡对应的墙。
 */
export declare function currentWall(state: ClimbState): Wall;
/**
 * 按 id 查岩点。
 * @param wall - 所查的墙。
 * @param id - 岩点 id。
 * @returns 岩点或 undefined。
 */
export declare function holdById(wall: Wall, id: number): Hold | undefined;
/**
 * 某只手当前所在的岩点。
 * @param state - 游戏状态。
 * @param hand - 手下标 0/1。
 * @returns 该手所在岩点。
 */
export declare function handHold(state: ClimbState, hand: 0 | 1): Hold;
/**
 * 生成一面墙：逐排推进，保证相邻两排的任意岩点对距离不超过 REACH-余量，
 * 且每 4 排内必有大把手（休息点），最后放置登顶岩点。
 * @param level - 关卡（1..3）。
 * @param rng - 注入的随机源。
 * @returns 生成的墙（纯数据）。
 */
export declare function createWall(level: number, rng: () => number): Wall;
/**
 * 创建初始状态：生成三面墙，双手放在第一面墙的起始大把手上。
 * @param rng - 注入的随机源。
 * @returns 初始游戏状态。
 */
export declare function createState(rng: () => number): ClimbState;
/**
 * 判定一次换手是否可行：阶段为攀爬、目标存在、且与松手前岩点距离不超过可达半径。
 * @param state - 游戏状态。
 * @param hand - 移动的手下标 0/1。
 * @param targetId - 目标岩点 id。
 * @returns 是否合法。
 */
export declare function canGrab(state: ClimbState, hand: 0 | 1, targetId: number): boolean;
/**
 * 执行一次换手：合法则更新手位、最高点与分数；抓到登顶岩点进入登顶阶段。
 * @param state - 游戏状态。
 * @param hand - 移动的手下标 0/1。
 * @param targetId - 目标岩点 id。
 * @returns 是否成功。
 */
export declare function grab(state: ClimbState, hand: 0 | 1, targetId: number): boolean;
/**
 * 推进一帧：结算体力（挂点消耗/并手休息/登顶消耗），推进登顶计时、换墙或判负。
 * @param state - 游戏状态。
 * @param dt - 帧时长（秒）。
 */
export declare function step(state: ClimbState, dt: number): void;
/** 机器人的一步建议。 */
export interface BotMove {
    hand: 0 | 1;
    targetId: number;
}
/**
 * 贪心机器人：体力不足且顶手在好点上时并手休息；否则低手抓上方可达、
 * 代价最低的岩点；无上方可达点时退而抓任意可达的上行/并手点。
 * @param state - 游戏状态。
 * @returns 建议的换手，或 null（登顶坚持/无可行动）。
 */
export declare function botMove(state: ClimbState): BotMove | null;
export {};
