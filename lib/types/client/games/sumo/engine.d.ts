/**
 * 相扑圈（sumo）纯逻辑引擎：土俵圈内两名圆盘力士的动量对抗。
 * 只含纯函数与可变状态对象，不含 DOM 与计时器；index.ts 用
 * requestAnimationFrame 驱动 step，单元测试用固定 dt 与注入的
 * mulberry32 种子驱动。
 */
/** 逻辑视口宽度（px）。 */
export declare const VIEW_W = 560;
/** 逻辑视口高度（px）。 */
export declare const VIEW_H = 400;
/** 土俵圈圆心 x（px）。 */
export declare const RING_CX = 280;
/** 土俵圈圆心 y（px）。 */
export declare const RING_CY = 235;
/** 土俵圈半径（px）：力士中心与圆心距离超过它即出局。 */
export declare const RING_R = 155;
/** 力士圆盘半径（px）。 */
export declare const DISK_R = 16;
/** 等级总数：连过 MAX_LEVEL 级即通关。 */
export declare const MAX_LEVEL = 3;
/** 每个等级需要连续击败的对手数。 */
export declare const OPPONENTS_PER_LEVEL = 3;
/** 力士圆盘：位置与速度。 */
export interface Disk {
    /** 中心 x（px）。 */
    x: number;
    /** 中心 y（px）。 */
    y: number;
    /** x 方向速度（px/s）。 */
    vx: number;
    /** y 方向速度（px/s）。 */
    vy: number;
}
/** 回合阶段：准备、对局、回合结束、失败终局、通关终局。 */
export type Phase = 'ready' | 'playing' | 'roundEnd' | 'over' | 'cleared';
/** AI 行为档位：鲁莽直冲 / 绕圈防守 / 沿边诱敌。 */
export type Tier = 'reckless' | 'defensive' | 'baiter';
/** 玩家输入：方向键合成的 -1/0/1 分量。 */
export interface SumoInput {
    /** x 方向指令（-1/0/1）。 */
    ax: number;
    /** y 方向指令（-1/0/1）。 */
    ay: number;
}
/** 最近一次碰撞的落点与冲量强度（渲染粒子用）。 */
export interface HitMark {
    /** 碰撞点 x。 */
    x: number;
    /** 碰撞点 y。 */
    y: number;
    /** 冲量大小（渲染粒子强度）。 */
    power: number;
}
/** 一局相扑的完整状态。 */
export interface SumoState {
    /** 总流逝时间（秒，终局后冻结）。 */
    t: number;
    /** 当前阶段内的时间（秒）。 */
    phaseT: number;
    /** 本回合内的时间（秒）。 */
    roundT: number;
    /** 玩家（蓝）力士。 */
    p: Disk;
    /** AI（红）力士。 */
    e: Disk;
    /** 当前阶段。 */
    phase: Phase;
    /** 当前对战内的回合序号（1 起）。 */
    round: number;
    /** 玩家在本对战内已赢下的回合数。 */
    wins: number;
    /** AI 在本对战内已赢下的回合数。 */
    eWins: number;
    /** 玩家累计赢下的回合总数（计分上报用，单调递增）。 */
    totalWins: number;
    /** 本等级内当前对手序号（0 起）。 */
    opponent: number;
    /** 当前等级（1 起）。 */
    level: number;
    /** AI 质量（玩家质量恒为 1）。 */
    massE: number;
    /** 最近一回合胜者（roundEnd 及之后有效）。 */
    lastRoundWinner: 'p' | 'e' | null;
    /** 终局标记：玩家失败。 */
    over: boolean;
    /** 终局标记：玩家通关。 */
    cleared: boolean;
    /** 帮助面板是否打开（playing 阶段打开时冻结模拟）。 */
    helpOpen: boolean;
    /** AI 绕圈方向（±1，每回合重掷）。 */
    orbitDir: number;
    /** 最近一次碰撞记录（无碰撞为 null）。 */
    lastHit: HitMark | null;
    /** 注入的随机源（AI 抖动等），测试注入 mulberry32。 */
    rng: () => number;
}
/**
 * mulberry32 确定性随机数生成器。
 * @param seed - 非负整数种子。
 * @returns 返回 [0,1) 随机数的函数，同种子序列完全一致。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 由等级推得 AI 质量：等级越高体重差越大。
 * @param level - 等级（1 起）。
 * @returns AI 质量（玩家质量恒为 1）。
 */
export declare function massOfLevel(level: number): number;
/**
 * 由对手序号推得 AI 档位：鲁莽 / 防守 / 诱敌轮转。
 * @param opponent - 对手序号（0 起）。
 * @returns 该对手的行为档位。
 */
export declare function tierOf(opponent: number): Tier;
/**
 * 开新局：等级 1 对手 0，双方在圈内静止对峙。
 * @param seed - rng 种子（默认 1，测试注入不同种子）。
 * @returns 初始状态。
 */
export declare function createState(seed?: number): SumoState;
/**
 * 推进一帧（dt 秒）：按阶段驱动准备倒计时、对局物理、回合结算。
 * @param state - 局状态（原地修改）。
 * @param dt - 步长（秒，上游已钳制）。
 * @param input - 本帧玩家方向输入。
 */
export declare function step(state: SumoState, dt: number, input: SumoInput): void;
/**
 * 处理一次两盘碰撞：位置分离 + 沿法线的冲量交换。
 * 冲量按质量反向均摊，总动量严格守恒；接触瞬间速度差给主动
 * 冲撞方一侧更大的冲量倍率（加成同时作用于双方，不破坏守恒）。
 * @param state - 局状态（原地修改两盘的位置与速度）。
 */
export declare function collide(state: SumoState): void;
/**
 * 力士当前速率（px/s）。
 * @param d - 力士圆盘。
 * @returns 速度矢量模长。
 */
export declare function diskSpeed(d: Disk): number;
