/**
 * 捞金鱼(goldfish)纯逻辑:俯视浅水槽,8~14 条金鱼各自带朝向、转向率与
 * 游速平滑游弋,并在纸网靠近时逃离网影(入水后逃得更快)。玩家用鼠标移动半径 46px 的纸网:
 * 按住左键把网压入水中——入水后移动变慢、纸网按秒损耗、快速拖动损耗更多;
 * 鱼完全进入网圈时松开左键即捞起(按鱼型计分,稀有金鱼分值最高),每捞一条
 * 纸网再撕开一道口子(大鱼撕得更多)。纸网耐久归零即破:生命 -1 并换新网,
 * 生命耗尽结束;倒计时归零也失败。5 关递增:配额更多、鱼更快、大鱼更多、
 * 纸网更薄、时间更紧。随机源一律来自注入的 mulberry32,引擎无 DOM、
 * 无全局状态,整局可由种子复现。时间单位秒。
 */
/** 逻辑画布宽 px。 */
export declare const VIEW_W = 640;
/** 逻辑画布高 px。 */
export declare const VIEW_H = 400;
/** 顶部 HUD 带高 px。 */
export declare const HUD_H = 40;
/** 底部提示带高 px。 */
export declare const FOOTER_H = 40;
/** 浅水槽矩形(HUD 与提示带之间)。 */
export declare const TANK: {
    readonly x: 16;
    readonly y: number;
    readonly w: number;
    readonly h: number;
};
/** 纸网半径 px。 */
export declare const SCOOP_R = 46;
/** 纸网离水时的最大移动速度 px/s。 */
export declare const RAISED_SPEED = 560;
/** 纸网入水后的最大移动速度 px/s。 */
export declare const LOWERED_SPEED = 200;
/** 鱼感知网影并开始逃离的距离 px(离水/入水都感知)。 */
export declare const FLEE_R = 110;
/** 纸网离水时鱼逃离网影的游速倍率。 */
export declare const SHADOW_BOOST = 1.15;
/** 纸网入水时鱼逃离的游速倍率(水花惊吓,更快)。 */
export declare const FLEE_BOOST = 1.4;
/** 纸网入水每秒基础损耗(耐久/秒)。 */
export declare const BASE_DRAIN = 2.5;
/** 纸网入水每移动 1px 的额外损耗。 */
export declare const SPEED_DRAIN = 0.02;
/** 初始生命数。 */
export declare const LIVES = 3;
/** 关卡总数。 */
export declare const LEVEL_COUNT = 5;
/** 鱼型:小鱼 / 中鱼 / 大鱼 / 稀有黄金鱼。 */
export type FishKind = 'small' | 'mid' | 'big' | 'golden';
/** 各鱼型固定参数。 */
export declare const FISH_STATS: Record<FishKind, {
    radius: number;
    points: number;
    tear: number;
    speedFactor: number;
}>;
/** 单关参数。 */
export interface LevelSpec {
    /** 本关需捞起的鱼数。 */
    quota: number;
    /** 水槽内鱼数。 */
    fishCount: number;
    /** 基准游速 px/s(再乘鱼型系数与个体差异)。 */
    speed: number;
    /** 大鱼出现概率。 */
    bigChance: number;
    /** 黄金鱼出现概率。 */
    goldenChance: number;
    /** 本关纸网耐久上限。 */
    dur: number;
    /** 本关倒计时秒。 */
    time: number;
}
/** 5 关参数表:配额更多、鱼更快更多、大鱼更多、纸网更薄、时间更紧。 */
export declare const LEVELS: readonly LevelSpec[];
/** 局面阶段:进行中 / 失败终局 / 通关。 */
export type Phase = 'playing' | 'over' | 'won';
/** 一条金鱼。 */
export interface Fish {
    /** 唯一编号(补鱼后递增)。 */
    id: number;
    /** 鱼型。 */
    kind: FishKind;
    /** 位置。 */
    x: number;
    y: number;
    /** 朝向弧度。 */
    heading: number;
    /** 游弋转向率 rad/s。 */
    turnRate: number;
    /** 游速 px/s。 */
    speed: number;
    /** 身体半径 px。 */
    radius: number;
    /** 尾鳍摆动相位。 */
    wag: number;
}
/** 纸网。 */
export interface Scoop {
    /** 网心位置。 */
    x: number;
    y: number;
    /** 是否压入水中。 */
    lowered: boolean;
    /** 当前耐久。 */
    dur: number;
    /** 本关耐久上限。 */
    maxDur: number;
    /** 本帧已移动距离 px(step 据此计损耗后清零)。 */
    moved: number;
}
/** 逻辑层向渲染层发出的一次性事件。 */
export type GoldfishEvent = {
    type: 'catch';
    x: number;
    y: number;
    kind: FishKind;
    points: number;
} | {
    type: 'tear';
    x: number;
    y: number;
} | {
    type: 'levelup';
    level: number;
};
/** 捞金鱼的完整可测状态。 */
export interface GoldfishState {
    /** 水槽内的鱼。 */
    fish: Fish[];
    /** 纸网。 */
    scoop: Scoop;
    /** 总得分。 */
    score: number;
    /** 当前关(1 起)。 */
    level: number;
    /** 剩余生命。 */
    lives: number;
    /** 本关剩余秒数。 */
    time: number;
    /** 本关已捞起鱼数。 */
    caught: number;
    /** 本关配额。 */
    quota: number;
    /** 阶段。 */
    phase: Phase;
    /** 注入的随机源。 */
    rng: () => number;
    /** 帧计数。 */
    tick: number;
    /** 待消费事件(index 层取走后清空)。 */
    events: GoldfishEvent[];
    /** 横幅文字。 */
    banner: string;
    /** 横幅剩余显示秒数。 */
    bannerT: number;
    /** 下一个鱼编号。 */
    nextId: number;
}
/** 鱼型的中文名。 */
export declare function fishLabel(kind: FishKind): string;
/**
 * mulberry32 确定性伪随机数发生器。
 * @param seed 32 位非负整数种子。
 * @returns 返回 0..1 均匀随机数的函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 读取当前阶段。函数内若经 tearScoop/advanceLevel 改过 phase,再直接比较
 * state.phase 会被 TypeScript 按早先字面量收窄而报「比较无意」;统一经此读取。
 * @param state 游戏状态。
 * @returns 当前阶段。
 */
export declare function readPhase(state: GoldfishState): Phase;
/**
 * 取走并清空待消费事件。
 * @param state 游戏状态。
 * @returns 自上次调用以来累积的事件(按发生顺序)。
 */
export declare function drainEvents(state: GoldfishState): GoldfishEvent[];
/**
 * 创建一局新游戏。
 * @param rng 注入的 0..1 随机源(mulberry32)。
 * @returns 第 1 关起始状态。
 */
export declare function createState(rng: () => number): GoldfishState;
/**
 * 把纸网朝目标点移动一帧:离水快、入水慢;累计移动距离供 step 计损耗。
 * @param state 游戏状态。
 * @param x 目标逻辑横坐标。
 * @param y 目标逻辑纵坐标。
 * @param dt 步长秒。
 */
export declare function moveScoop(state: GoldfishState, x: number, y: number, dt: number): void;
/**
 * 压网入水 / 提网出水。提网瞬间,所有完全进入网圈的鱼一并捞起:按鱼型
 * 计分并撕裂纸网,捕走的鱼随即补齐;耐久归零则破网,捞够配额则过关。
 * @param state 游戏状态。
 * @param lowered true 入水,false 提网。
 */
export declare function setLowered(state: GoldfishState, lowered: boolean): void;
/**
 * 推演一帧:倒计时、鱼群游动、纸网损耗。倒计时归零失败;耐久归零破网。
 * @param state 游戏状态。
 * @param dt 步长秒。
 */
export declare function step(state: GoldfishState, dt: number): void;
