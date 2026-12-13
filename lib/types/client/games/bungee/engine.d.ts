/**
 * 蹦极救援纯逻辑：侧视峡谷场景，跳跃者站在左侧高台，身上系着一根连到
 * 上方悬臂的弹力绳。起跳前用上下键调节绳长：绳太短够不到深处目标，绳太
 * 长则会一头砸进水底礁石。起跳后跳跃者自由下落、拉长弹力绳减速回弹并
 * 转为钟摆摆动；摆动中按空格松绳，跳跃者成为自由抛体，需穿过空中救援
 * 目标（待救人员 / 穿越光环）并落在下方安全浮台内；落入水域或礁石损失
 * 一条生命。水平风力全程吹偏轨迹。共 5 关，目标更深、更偏侧、风力更强、
 * 安全浮台更窄。所有随机来自注入的 mulberry32，固定子步推进，同种子同
 * 输入逐步重放完全确定。时间单位秒，坐标单位逻辑像素（y 向下）。
 */
/** 逻辑画布宽。 */
export declare const VIEW_W = 640;
/** 逻辑画布高。 */
export declare const VIEW_H = 480;
/** 高台甲板面 y。 */
export declare const DECK_Y = 74;
/** 悬臂锚点 x。 */
export declare const ANCHOR_X = 240;
/** 悬臂锚点 y。 */
export declare const ANCHOR_Y = 74;
/** 跳跃者起跳点 x（左侧高台边缘）。 */
export declare const JUMP_X = 122;
/** 峡谷水面 y（安全浮台与落水判定高度）。 */
export declare const WATER_Y = 414;
/** 跳跃者碰撞半径。 */
export declare const JUMPER_R = 11;
/** 重力加速度 px/s²。 */
export declare const GRAVITY = 420;
/** 弹力绳弹性模量分子（实际劲度系数 k = CORD_EA / cordLen）。 */
export declare const CORD_EA = 25200;
/** 弹力绳最大拉伸倍数（硬约束上限，跳跃者绝不超过 cordLen * MAX_STRETCH）。 */
export declare const MAX_STRETCH = 1.25;
/** 绳径向阻尼（吸收多余纵振并过渡为平滑钟摆摆动）。 */
export declare const RADIAL_DAMP = 4;
/** 空气阻尼（每秒速度衰减比例）。 */
export declare const AIR_DAMP = 0.02;
/** 起跳初速度水平分量。 */
export declare const LAUNCH_VX = 10;
/** 起跳初速度竖直分量（向上为负）。 */
export declare const LAUNCH_VY = -12;
/** 固定物理子步秒数。 */
export declare const SUBSTEP: number;
/** 可调绳长下限。 */
export declare const MIN_CORD = 120;
/** 可调绳长上限（调至约 305 及以上时底部回弹会触水撞伤）。 */
export declare const MAX_CORD = 320;
/** 单次按键调节绳长步长。 */
export declare const CORD_STEP = 5;
/** 摆动最低点相对锚点深度与绳长之比。 */
export declare const BOTTOM_RATIO = 1.115;
/** 摆动超时秒数（超时自动松绳，避免无限悬挂）。 */
export declare const SWING_TIMEOUT = 14;
/** 初始生命数。 */
export declare const START_LIVES = 3;
/** 总关数。 */
export declare const LEVEL_COUNT = 5;
/** 救援目标：待救人员或空中穿越光环。 */
export interface BungeeTarget {
    /** 目标编号。 */
    id: number;
    /** 目标类型。 */
    kind: 'person' | 'ring';
    /** 中心 x。 */
    x: number;
    /** 中心 y。 */
    y: number;
    /** 捕获半径。 */
    r: number;
    /** 是否已救援 / 已穿过。 */
    captured: boolean;
}
/** 单关配置参数。 */
export interface BungeeLevel {
    /** 本关目标数量。 */
    targetCount: number;
    /** 目标高度上界（最小 y）。 */
    minY: number;
    /** 目标高度下界（最大 y，越大落差越深）。 */
    maxY: number;
    /** 目标水平最小 x。 */
    minX: number;
    /** 目标水平最大 x（越大需横向摆幅越宽）。 */
    maxX: number;
    /** 风力绝对值下限 px/s²。 */
    windMin: number;
    /** 风力绝对值上限 px/s²。 */
    windMax: number;
    /** 水面安全浮台宽度。 */
    zoneW: number;
    /** 目标判定半径。 */
    targetR: number;
}
/** 5 关递进：目标更低需更长绳落、更偏侧需更大摆幅、风力更强、安全浮台更窄。 */
export declare const LEVELS: readonly BungeeLevel[];
/** 游戏事件类型（供渲染层触发粒子与视觉反馈）。 */
export type BungeeEventType = 'taut' | 'release' | 'capture' | 'impact' | 'splash' | 'safe' | 'levelup' | 'gameover';
/** 单条游戏事件。 */
export interface BungeeEvent {
    /** 事件类型。 */
    type: BungeeEventType;
    /** 事件发生 x。 */
    x: number;
    /** 事件发生 y。 */
    y: number;
}
/** 蹦极救援纯逻辑状态（无 DOM）。 */
export interface BungeeState {
    /** 跳跃者位置与速度。 */
    jumper: {
        x: number;
        y: number;
        vx: number;
        vy: number;
    };
    /** 当前选定绳长（起跳前可用上下键调节）。 */
    cordLen: number;
    /** 空中物理阶段：下落 / 回弹摆动 / 松绳自由抛体。 */
    phase: 'fall' | 'swing' | 'released';
    /** 是否站在高台甲板上等待起跳。 */
    aboard: boolean;
    /** 本关救援目标列表。 */
    targets: BungeeTarget[];
    /** 水平风力加速度（正值向右，负值向左）。 */
    wind: number;
    /** 当前关卡序号（0 起）。 */
    level: number;
    /** 剩余生命。 */
    lives: number;
    /** 是否已结束（失败或全通关）。 */
    over: boolean;
    /** 是否全关通关。 */
    won: boolean;
    /** 当前得分。 */
    score: number;
    /** 累计推进秒数。 */
    time: number;
    /** 本跳已摆动秒数。 */
    swingTime: number;
    /** 水面安全浮台位置（左边缘 x 与宽度 w）。 */
    zone: {
        x: number;
        w: number;
    };
    /** 最近一次结算原因（用于失败提示文案）。 */
    lastOutcome: '' | 'safe' | 'impact' | 'splash';
    /** 是否处于暂停态。 */
    paused: boolean;
    /** 是否打开玩法说明面板。 */
    helpOpen: boolean;
    /** 顶部浮动提示横幅文案。 */
    banner: string;
    /** 横幅剩余显示秒数。 */
    bannerTimer: number;
    /** 本帧事件队列（每次 step 清空重写）。 */
    events: BungeeEvent[];
    /** 注入的确定性随机源。 */
    rng: () => number;
}
/**
 * mulberry32 伪随机数生成器：小而快，同 seed 序列完全确定。
 * @param seed - 整数种子。
 * @returns 返回 [0, 1) 浮点数的随机源函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 读取指定关卡配置。
 * @param level - 关卡序号（0 起，越界钳制至首尾）。
 * @returns 关卡配置。
 */
export declare function levelDef(level: number): BungeeLevel;
/**
 * 估算给定绳长下弹性回弹的最低点 y。
 * @param cordLen - 弹力绳自然长度。
 * @returns 估算最低点 y。
 */
export declare function cordBottomY(cordLen: number): number;
/**
 * 根据目标最低点 y 反推合法绳长。
 * @param lowestY - 期望到达的最低点 y。
 * @returns 按步长对齐并钳制后的绳长。
 */
export declare function cordForLowestY(lowestY: number): number;
/**
 * 将绳长按步长对齐并限制在 [MIN_CORD, MAX_CORD]。
 * @param cordLen - 任意绳长。
 * @returns 合法绳长。
 */
export declare function clampCord(cordLen: number): number;
/**
 * 按步长调节绳长（仅站在高台甲板且未结束时生效）。
 * @param state - 游戏状态。
 * @param delta - 调节格数（正数加长，负数缩短）。
 * @returns 调节后的绳长。
 */
export declare function adjustCord(state: BungeeState, delta: number): number;
/**
 * 预测当前若松绳后落到水面的落点（供渲染层预览虚线与落点标尺）。
 * @param state - 游戏状态。
 * @returns 落点 x 与预计耗时秒；在甲板等待时返回 null。
 */
export declare function predictLanding(state: BungeeState): {
    x: number;
    t: number;
} | null;
/**
 * 生成指定关卡的风力、目标布局与水面安全浮台。
 * @param level - 关卡序号（0 起）。
 * @param rng - 注入的随机源。
 * @returns 本关风力、目标数组与安全区。
 */
export declare function buildLevel(level: number, rng: () => number): {
    wind: number;
    targets: BungeeTarget[];
    zone: {
        x: number;
        w: number;
    };
};
/**
 * 创建一局新游戏状态。
 * @param rng - 注入的随机源（由 mulberry32 产生）。
 * @param startLevel - 起始关卡序号（默认 0）。
 * @returns 初始状态。
 */
export declare function createState(rng: () => number, startLevel?: number): BungeeState;
/**
 * 起跳：站在高台时以当前绳长跃入峡谷。
 * @param state - 游戏状态。
 * @returns 是否成功起跳。
 */
export declare function jump(state: BungeeState): boolean;
/**
 * 松绳：在空中下落或摆动期间脱离弹力绳，转为自由抛体运动。
 * @param state - 游戏状态。
 * @returns 是否成功松绳。
 */
export declare function release(state: BungeeState): boolean;
/**
 * 推进游戏物理与状态（固定子步，dt 上限 0.05 秒）。
 * @param state - 游戏状态。
 * @param dt - 帧间隔秒数。
 */
export declare function step(state: BungeeState, dt: number): void;
