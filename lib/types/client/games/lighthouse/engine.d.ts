/**
 * 「灯塔引航 Lighthouse」纯逻辑：俯视海图，灯塔立于海面中央，光束以恒定
 * 角速度扫过 360°。货船从画布上/左/右三边随机进场、大致朝向底部港口；
 * 只有被光束照亮的船会修正航向：绕开礁石与灯塔岛并直取港口，黑暗中的船
 * 则按惯性直行（可能撞上礁石）。撞礁扣一条命（共 3 条），命尽或超时判负；
 * 引航足额数量的船进港即过关，共 5 关，难度递增（船更快、礁石更多、光束
 * 角速度上限更低）。所有随机都来自注入种子的 mulberry32，同种子同操作
 * 序列逐步重放完全确定；时间单位秒，坐标为逻辑像素（画布 y 向下）。
 */
/** 逻辑画布宽 px。 */
export declare const VIEW_W = 640;
/** 逻辑画布高 px。 */
export declare const VIEW_H = 480;
/** 灯塔（小岛）位置 px。 */
export declare const LIGHTHOUSE: {
    x: number;
    y: number;
};
/** 灯塔岛碰撞半径 px。 */
export declare const ISLAND_R = 22;
/** 港口位置 px。 */
export declare const PORT: {
    x: number;
    y: number;
};
/** 靠泊判定半径 px（自港口中心起算）。 */
export declare const DOCK_R = 34;
/** 船体碰撞半径 px。 */
export declare const SHIP_R = 9;
/** 光束半角 rad。 */
export declare const BEAM_HALF = 0.36;
/** 光束有效距离 px。 */
export declare const BEAM_RANGE = 620;
/** 默认扫掠角速度 rad/s（正值顺时针）。 */
export declare const BASE_OMEGA = 0.55;
/** 按键调节角速度的加速度 rad/s²。 */
export declare const KEY_ACCEL = 3.2;
/** 被照亮船只的转向速率 rad/s。 */
export declare const TURN_RATE = 3;
/** 黑暗中自保转向速率(仅避礁,远慢于照亮时的寻港转向)。 */
export declare const DARK_TURN = 0.45;
/** 黑暗中自保斥力的触发半径(窄:只救真要撞的,不干扰开阔水域直行)。 */
export declare const DARK_REPEL = 105;
/** 黑暗中弱自航窗口:航向与港口方向偏差小于该值时缓慢归港(rad)。 */
export declare const DARK_HOME_WINDOW = 1.2;
/** 黑暗中斥力权重(低于照亮时的 REPEL_W,倾向绕行而非调头)。 */
export declare const DARK_REPEL_W = 2;
/** 礁石斥力生效距离 px（自危险面起算）。 */
export declare const REPEL_R = 150;
/** 礁石斥力权重（与港口吸引力 1.0 相对）。 */
export declare const REPEL_W = 2.2;
/** 初始生命数。 */
export declare const START_LIVES = 4;
/** 过关横幅停留秒。 */
export declare const BANNER_S = 1.8;
/** 船只驶离画布多远即移除 px。 */
export declare const DESPAWN_MARGIN = 40;
/** 同屏船只上限。 */
export declare const MAX_SHIPS = 3;
/** 出生安全采样:朝港直线前多少 px 内检查礁石。 */
export declare const SPAWN_SAFE = 150;
/** 出生安全采样的横向余量 px。 */
export declare const SPAWN_LATERAL = 26;
/** 出生安全采样最大重试次数。 */
export declare const SPAWN_TRIES = 30;
/** 布局可解性验证的最大重掷盘数。 */
export declare const LAYOUT_TRIES = 25;
/** 礁石生成约束：离画布边、离港口、离灯塔、两两中心间距，均 px。 */
export declare const EDGE_CLEAR = 100;
export declare const PORT_CLEAR = 110;
export declare const LH_CLEAR = 72;
export declare const ROCK_GAP = 82;
/** 一关的难度参数。 */
export interface LevelConfig {
    /** 本关需引航进港的船数。 */
    ships: number;
    /** 船速 px/s。 */
    speed: number;
    /** 礁石数量。 */
    rocks: number;
    /** 光束角速度上限 rad/s。 */
    omegaMax: number;
    /** 本关时限 s。 */
    time: number;
    /** 平均进船间隔 s。 */
    spawnGap: number;
}
/** 5 关配置：难度递增（船更快、礁石更多、光束更迟钝）。 */
export declare const LEVELS: LevelConfig[];
/** 总关数。 */
export declare const LEVEL_COUNT: number;
/**
 * 取第 level 关的配置（越界时钳到首末关）。
 * @param level - 1 起的关卡号。
 * @returns 该关的难度参数。
 */
export declare function levelConfig(level: number): LevelConfig;
/** 一艘货船。 */
export interface Ship {
    /** 稳定自增 id。 */
    id: number;
    x: number;
    y: number;
    /** 航向 rad（0 为正东，正值向下）。 */
    heading: number;
    /** 速度 px/s。 */
    speed: number;
}
/** 一块礁石（verts 为 8 个顶点半径，碰撞与绘制同源）。 */
export interface Rock {
    x: number;
    y: number;
    /** 碰撞半径 px。 */
    r: number;
    /** 8 个顶点半径 px（确定性的不规则轮廓）。 */
    verts: number[];
}
/** 局面阶段。 */
export type LighthousePhase = 'playing' | 'levelClear' | 'over' | 'win';
/** 每帧输入：左右键微调角速度，或一个优先扫向的目标角。 */
export interface LighthouseInput {
    /** 按住 ←（角速度向负方向调）。 */
    left: boolean;
    /** 按住 →（角速度向正方向调）。 */
    right: boolean;
    /** 点击海面产生的优先扫向角 rad；null 表示无目标。 */
    targetAngle: number | null;
}
/** 无输入常量（测试与 index 层复用）。 */
export declare const NO_INPUT: LighthouseInput;
/** 完整游戏状态（纯数据，无 DOM）。 */
export interface LighthouseState {
    /** 注入的确定性随机源。 */
    rng: () => number;
    /** 创建时的种子（诊断与测试）。 */
    seed: number;
    /** 在航船只。 */
    ships: Ship[];
    /** 本关礁石。 */
    rocks: Rock[];
    /** 港口位置。 */
    port: {
        x: number;
        y: number;
    };
    /** 光束当前指向 rad。 */
    beamAngle: number;
    /** 光束当前角速度 rad/s。 */
    beamOmega: number;
    /** 剩余生命。 */
    lives: number;
    /** 当前关（1 起）。 */
    level: number;
    /** 本关已进港船数。 */
    docked: number;
    /** 全局累计进港船数。 */
    dockedTotal: number;
    /** 得分（每进港一船 +100）。 */
    score: number;
    /** 累计模拟秒。 */
    time: number;
    /** 本关剩余秒。 */
    timeLeft: number;
    /** 距下一艘进场船秒。 */
    spawnIn: number;
    /** 下一艘船的 id。 */
    nextId: number;
    /** 局面阶段。 */
    phase: LighthousePhase;
    /** 是否已结束（over 或 win）。 */
    over: boolean;
    /** 失败原因（over 时非空）。 */
    reason: 'wreck' | 'timeout' | null;
    /** 过关横幅剩余秒。 */
    bannerTimer: number;
    /** 帮助面板开关（渲染层读取）。 */
    helpOpen: boolean;
    /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
    paused: boolean;
}
/**
 * mulberry32 伪随机数生成器：小而快，同 seed 序列确定。
 * @param seed - 非负整数种子。
 * @returns 返回 [0,1) 均匀随机数的函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 角度归一到 [-π, π]。
 * @param a - 任意弧度值。
 * @returns 等价的 [-π, π] 弧度。
 */
export declare function normAngle(a: number): number;
export declare function generateRocks(rng: () => number, level: number): Rock[];
/**
 * 创建一局初始状态。
 * @param seed - 种子（默认取一个随机 32 位值）。
 * @returns 第 1 关的初始状态。
 */
export declare function createState(seed?: number): LighthouseState;
/**
 * 一艘船当前是否被光束照亮。
 * @param state - 局面。
 * @param ship - 目标船。
 * @returns 灯塔到船的方位角落在光束半角内即 true。
 */
export declare function isIlluminated(state: LighthouseState, ship: Ship): boolean;
/**
 * 一点到最近危险源（礁石或灯塔岛）表面的距离。
 * @param state - 局面。
 * @param x - 点 x。
 * @param y - 点 y。
 * @returns 最近表面距离 px（全空时为 Infinity）。
 */
export declare function nearestHazardDist(state: LighthouseState, x: number, y: number): number;
/**
 * 推进局面 dt 秒：光束、进船、照亮转向 / 黑暗惯性、撞礁、靠泊、超时与
 * 过关判定全部在此完成（纯函数式原地修改）。
 * @param state - 局面（原地修改）。
 * @param dt - 步长秒。
 * @param input - 本帧输入。
 */
export declare function step(state: LighthouseState, dt: number, input: LighthouseInput): void;
