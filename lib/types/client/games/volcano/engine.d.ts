/**
 * 火山大逃亡（volcano）纯逻辑：横版自动奔跑 + 跳跃的关卡制逃生。
 * 玩家从左侧喷发的火山向右奔向关卡尽头的安全区；5 关递进。
 * 无 DOM、无 canvas，全部随机来自注入的 mulberry32 rng，同 seed 下
 * 逐步重放完全确定，可直接单测。
 */
/** 逻辑视口宽（px）。 */
export declare const VIEW_W = 640;
/** 逻辑视口高（px）。 */
export declare const VIEW_H = 280;
/** 地面 y（画布坐标）。 */
export declare const GROUND_Y = 230;
/** 玩家在屏幕上的固定横坐标（左缘）。 */
export declare const PLAYER_X = 90;
/** 玩家碰撞盒宽。 */
export declare const PLAYER_W = 26;
/** 玩家碰撞盒高。 */
export declare const PLAYER_H = 36;
/** 满级血量。 */
export declare const HP_MAX = 3;
/** 熔岩弹边长。 */
export declare const ROCK_SIZE = 22;
/** 关卡参数：长度、速度、地面障碍密度、熔岩弹频率与危险组合。 */
export interface LevelConfig {
    /** 关卡长度（世界 px），跑到头即抵达安全区。 */
    len: number;
    /** 奔跑速度（世界 px/s）。 */
    speed: number;
    /** 相邻地面障碍（裂缝/落石）的最小间距（px）。 */
    gapMin: number;
    /** 地面障碍的最大间距（px）。 */
    gapMax: number;
    /** 熔岩弹的平均生成间隔（s）。 */
    rockEvery: number;
    /** 本关是否出现落石。 */
    fallers: boolean;
    /** 本关是否出现火山灰窗口。 */
    hail: boolean;
}
/** 5 关难度表：速度、障碍密度与危险组合逐关递增。 */
export declare const LEVELS: readonly LevelConfig[];
/** 地面岩浆裂缝：必须跳过的静止矩形。 */
export interface Crack {
    kind: 'crack';
    /** 世界横坐标（左缘）。 */
    wx: number;
    /** 裂缝宽（px）。 */
    w: number;
}
/** 落石：先在顶部警示，再下落，砸地后短暂留碎石堆。 */
export interface Faller {
    kind: 'faller';
    /** 世界横坐标。 */
    wx: number;
    /** idle 未激活 / warn 警示 / fall 下落 / rubble 碎石堆。 */
    phase: 'idle' | 'warn' | 'fall' | 'rubble';
    /** 阶段计时（s）。 */
    t: number;
    /** 落石顶缘 y（仅 fall 阶段有效）。 */
    y: number;
    /** 落石竖直速度。 */
    vy: number;
    /** 碎石堆剩余秒数。 */
    life: number;
}
/** 岩檐：火山灰窗口内站入其下可免伤。 */
export interface Overhang {
    /** 世界横坐标（左缘）。 */
    wx: number;
    /** 岩檐宽（px）。 */
    w: number;
}
/** 火山灰窗口：世界坐标区间 [from, to) 内下灰雹。 */
export interface HailWindow {
    from: number;
    to: number;
}
/** 熔岩弹：高弹为从身后越过玩家头顶的抛物线岩浆弹（只撞滞空者），
 * 低弹为贴地滚行的滚石（必须跳过）；两者交替生成。 */
export interface Rock {
    /** 世界横坐标（左缘）。 */
    wx: number;
    /** 世界速度（> 本关 speed，会追上玩家）。 */
    vx: number;
    /** 顶缘 y。 */
    y: number;
    /** 竖直速度（仅 lob 上升/下落期有效）。 */
    vy: number;
    /** lob 抛物线弹 / roller 贴地滚石。 */
    kind: 'lob' | 'roller';
}
/** 帧输入：jumpEdge 为按下沿，jumpHeld 为按住电平（长按跳更高）。 */
export interface VolcanoInput {
    jumpEdge: boolean;
    jumpHeld: boolean;
}
export interface VolcanoState {
    /** 跑步进度（世界 px，0 到 LEVELS[level].len）。 */
    x: number;
    /** 玩家顶缘 y。 */
    y: number;
    /** 玩家竖直速度。 */
    vy: number;
    /** 当前血量（0-3）。 */
    hp: number;
    /** 本局累计秒数（结束后冻结）。 */
    time: number;
    /** 当前关卡下标（0-4）。 */
    level: number;
    /** 局面结束（失败或通关）。 */
    over: boolean;
    /** true 为通关（5 关全部通过）。 */
    won: boolean;
    /** 是否在地面。 */
    onGround: boolean;
    /** 受击无敌剩余秒数。 */
    invuln: number;
    /** 火山灰累积秒数（裸露加、岩檐下减）。 */
    ash: number;
    /** 地面障碍（裂缝 + 落石）。 */
    obstacles: (Crack | Faller)[];
    /** 岩檐列表。 */
    overhangs: Overhang[];
    /** 火山灰窗口列表。 */
    hails: HailWindow[];
    /** 活动熔岩弹列表。 */
    rocks: Rock[];
    /** 距下一颗熔岩弹的秒数。 */
    nextRockIn: number;
    /** 上一颗熔岩弹是否高弹（交替用）。 */
    lastRockHigh: boolean;
    /** 注入的确定性 rng。 */
    rng: () => number;
}
/** mulberry32 种子随机数发生器（确定性，[0, 1)）。 */
export declare function mulberry32(seed: number): () => number;
/** 矩形（纯几何碰撞用）。 */
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** 宽容收缩后的 AABB 相交判定。 */
export declare function collides(a: Rect, b: Rect): boolean;
/** 玩家当前碰撞盒。 */
export declare function playerRect(state: VolcanoState): Rect;
/** 裂缝的碰撞盒（屏幕坐标）。 */
export declare function crackRect(crack: Crack, x: number): Rect;
/** 熔岩弹的碰撞盒（屏幕坐标）。 */
export declare function rockRect(rock: Rock, x: number): Rect;
/** 落石碎石堆的碰撞盒（屏幕坐标；仅 rubble 阶段参与碰撞）。 */
export declare function fallerRect(faller: Faller, x: number): Rect;
/**
 * 开新的一局。
 * @param rng - 注入的随机数发生器（同 seed 重放确定）。
 */
export declare function createState(rng?: () => number): VolcanoState;
/**
 * 推进 dt 秒。
 * @param state - 局面（原地修改）。
 * @param dt - 步长秒（上游已钳制到 <= 1/30）。
 * @param input - 本帧输入。
 */
export declare function step(state: VolcanoState, dt: number, input: VolcanoInput): void;
