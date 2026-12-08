/**
 * 跳绳（Jump Rope）纯逻辑：双人轮流的节奏跳绳。绳子绕跳绳者旋转，
 * 角速度按关卡档位递增，最后一关为双摇挑战（转速倍增、空中过绳计
 * 双倍）。绳子扫过脚下的一瞬：人在空中算一次成功；人在地上算绊绳
 * —— 当前玩家扣一条命并换人，两名玩家生命都耗尽即结束；累计成功
 * 分达到 LEVEL_COUNT * LEVEL_GOAL 即通关。随机性全部来自注入的
 * mulberry32（开局角度/转速微抖、升关转速微抖），同种子可确定性重放。
 * ropeAngle 不取模、单调递增，过脚判定用整圈计数差，免浮点回绕。
 * 时间单位秒；y 为离地高度（向上为正，0 = 在地上）。
 */
/** 逻辑画布宽。 */
export declare const VIEW_W = 480;
/** 逻辑画布高。 */
export declare const VIEW_H = 360;
/** 跳绳者脚下中心 x。 */
export declare const PLAYER_X = 150;
/** 地面 y（渲染用）。 */
export declare const GROUND_Y = 300;
/** 绳子旋转中心 y（髋部高度，渲染用）。 */
export declare const PIVOT_Y = 230;
/** 绳长（旋转半径，渲染用）。 */
export declare const ROPE_R = 78;
/** 绳子指向正下方（扫过脚下）的角度。 */
export declare const FOOT_ANGLE: number;
/** 每名玩家的初始生命。 */
export declare const LIVES_PER_PLAYER = 2;
/** 每关需要的累计成功分。 */
export declare const LEVEL_GOAL = 8;
/** 关卡总数。 */
export declare const LEVEL_COUNT = 5;
/** 双摇挑战关（最后一关）。 */
export declare const DOUBLE_LEVEL = 5;
/** 双摇关角速度倍率。 */
export declare const DOUBLE_MULT = 2.4;
/** 第 1 关角速度 rad/s。 */
export declare const OMEGA_BASE = 4;
/** 一步内产生、供组装层消费的事件。 */
export interface JumpRopeEvent {
    kind: 'hit' | 'trip' | 'levelup' | 'win' | 'over';
    /** 事件所属玩家。 */
    player: 0 | 1;
    /** 本次成功得分增量（hit 为 1 或 2，其余为 0）。 */
    count: number;
}
export interface JumpRopeState {
    phase: 'playing' | 'over' | 'win';
    /** 绳角 rad（不取模、单调递增；FOOT_ANGLE + 2πk 为扫过脚下时刻）。 */
    ropeAngle: number;
    /** 角速度 rad/s。 */
    ropeOmega: number;
    /** 竖直速度 px/s（向上为正）。 */
    vy: number;
    /** 离地高度 px（0 = 在地上）。 */
    y: number;
    /** 再起跳冷却剩余 s。 */
    cooldown: number;
    /** 当前玩家的连续成功分（绊绳清零）。 */
    hits: number;
    /** 当前行动玩家。 */
    turn: 0 | 1;
    /** 关卡（1..LEVEL_COUNT）。 */
    level: number;
    /** 两名玩家的剩余生命。 */
    lives: [number, number];
    /** 双摇关标记（空中过绳一次计 2 分）。 */
    double: boolean;
    /** 与 phase === 'over' 同步的布尔镜像（组装层/测试便捷）。 */
    over: boolean;
    /** 暂停（step 空转，渲染层显示暂停遮罩）。 */
    paused: boolean;
    /** 帮助面板开关（渲染层读取）。 */
    helpOpen: boolean;
    /** 累计成功分（两名玩家合计，即计分板分数）。 */
    totalHits: number;
    /** 已进行时间 s。 */
    t: number;
    /** 注入的确定性随机源。 */
    rng: () => number;
}
/**
 * mulberry32 确定性随机数发生器。
 * @param seed - 非负整数种子。
 * @returns 返回 [0,1) 均匀随机数的函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 第 level 关的基础角速度：档位随关卡线性递增，双摇关再乘倍率。
 * @param level - 关卡（越界值会被钳到 1..LEVEL_COUNT）。
 * @returns 该关角速度 rad/s（不含运行时微抖）。
 */
export declare function tierOmega(level: number): number;
/**
 * 累计成功分对应的关卡（封顶 LEVEL_COUNT）。
 * @param totalHits - 累计成功分。
 * @returns 关卡号 1..LEVEL_COUNT。
 */
export declare function levelForHits(totalHits: number): number;
/**
 * 当前角度再转多少弧度会下一次扫过脚下。
 * @param angle - 绳角 rad（任意值，含不取模的累积角）。
 * @returns 前向角距 [0, 2π)。
 */
export declare function forwardToFoot(angle: number): number;
/**
 * 节奏提示强度 0..1：绳过头顶进入下摆半圈后从 0 渐亮，距脚下最后
 * 1.2 rad 满强度；上摆半圈（远离脚下）恒为 0。给玩家“准备起跳”的
 * 地面预告闪光。
 * @param state - 游戏状态。
 * @returns 闪光强度 0..1。
 */
export declare function footFlash(state: JumpRopeState): number;
/**
 * 开一局：绳从头顶附近起转（开局有接近半圈的反应时间），角度与
 * 转速各带一次取自注入 rng 的微抖。
 * @param rng - 注入的确定性随机源（如 mulberry32(seed)）。
 * @returns 初始状态。
 */
export declare function createState(rng?: () => number): JumpRopeState;
/**
 * 推进一帧：先处理起跳（落地且冷却完毕才生效），再积分竖直物理，
 * 再转绳并用整圈计数差判定本帧扫脚次数；每次扫脚按空中/地上分别
 * 记成功或绊绳。暂停或已结束时空转。
 * @param state - 局面（原地修改）。
 * @param dt - 时长 s（上游已钳制到 ≤ 0.05）。
 * @param jumpEdge - 本帧是否按下起跳（边沿触发，仅本帧有效）。
 * @returns 本帧产生的事件列表（可能为空）。
 */
export declare function step(state: JumpRopeState, dt: number, jumpEdge: boolean): JumpRopeEvent[];
