/**
 * 塔台指挥（ATC）纯逻辑：顶视雷达空域，飞机携带航向/高度层/速度/燃油从
 * 四边随机进场；玩家指挥其对准底部跑道（左进右出，降落航向 0° 即正东）降
 * 落。同层两机距离过近先记警告（渲染闪烁），小于坠机半径即失败；单机燃油
 * 耗尽、完全进入雷达后再出界均判失败。每关需降落的目标数递增、进场间隔递
 * 减，共 5 关。所有随机都来自注入的 rng（mulberry32），同 seed 下逐步重放
 * 完全确定。时间单位秒，坐标单位逻辑像素（画布 y 向下，航向 90° 为正南）。
 */
/** 逻辑画布宽。 */
export declare const VIEW_W = 480;
/** 逻辑画布高。 */
export declare const VIEW_H = 640;
/** 跑道左端 x（入口区起点）。 */
export declare const RX1 = 120;
/** 跑道右端 x。 */
export declare const RX2 = 420;
/** 跑道中线 y（降落航线高度）。 */
export declare const RY = 584;
/** 跑道矩形顶边 y。 */
export declare const RUNWAY_TOP = 572;
/** 跑道矩形高。 */
export declare const RUNWAY_H = 24;
/** 入口区宽（自 RX1 起）。 */
export declare const ENTRY_W = 110;
/** 入口区相对中线 y 的半高。 */
export declare const ENTRY_HALF_Y = 30;
/** 每次转向的角度（度）。 */
export declare const TURN_STEP = 15;
/** 最大高度层（0-5）。 */
export declare const ALT_MAX = 5;
/** 快速 px/s。 */
export declare const FAST_SPEED = 62;
/** 慢速 px/s（落地必须慢速）。 */
export declare const SLOW_SPEED = 32;
/** 对准跑道方向的容差（度），18° 对新手更宽容。 */
export declare const ALIGN_TOL = 18;
/** 同层警告半径 px。 */
export declare const WARN_R = 30;
/** 同层坠机半径 px。 */
export declare const CRASH_R = 14;
/** 每机燃油秒数。 */
export declare const FUEL_SECONDS = 100;
/** 总关数。 */
export declare const LEVEL_COUNT = 5;
/** mulberry32 伪随机数生成器：小而快，同 seed 序列确定。 */
export declare function mulberry32(seed: number): () => number;
/** 一架进场飞机。 */
export interface AtcPlane {
    /** 呼号编号（递增，显示为 A+id）。 */
    id: number;
    /** 位置 x。 */
    x: number;
    /** 位置 y。 */
    y: number;
    /** 航向（度，0=正东，90=正南）。 */
    heading: number;
    /** 高度层 0-5。 */
    alt: number;
    /** 当前速度 px/s（FAST_SPEED 或 SLOW_SPEED）。 */
    speed: number;
    /** 剩余燃油秒数。 */
    fuel: number;
    /** 完全进入雷达区后置 true（此后出界判失败）。 */
    entered: boolean;
}
/** 局面阶段。 */
export type AtcPhase = 'playing' | 'over' | 'win';
/** 一对同层告警飞机（存 id）。 */
export interface AtcWarning {
    /** 甲机 id。 */
    a: number;
    /** 乙机 id。 */
    b: number;
}
/** 完整游戏状态（纯数据，无 DOM）。 */
export interface AtcState {
    /** 注入的随机源。 */
    rng: () => number;
    /** 空域中的飞机。 */
    planes: AtcPlane[];
    /** 选中飞机 id（null 未选）。 */
    selected: number | null;
    /** 下一架飞机的 id。 */
    nextId: number;
    /** 距下一次进场秒数。 */
    spawnTimer: number;
    /** 本关已进场架数。 */
    spawnedThisLevel: number;
    /** 本关已降落架数。 */
    landed: number;
    /** 当前关（0 基）。 */
    level: number;
    /** 得分。 */
    score: number;
    /** 阶段。 */
    phase: AtcPhase;
    /** 是否已结束（over 或 win）。 */
    over: boolean;
    /** 失败原因（over 时非空）。 */
    reason: 'crash' | 'fuel' | 'exit' | null;
    /** 横幅文案。 */
    banner: string;
    /** 横幅剩余秒数。 */
    bannerTimer: number;
    /** 本步同层告警对。 */
    warnings: AtcWarning[];
    /** 帮助面板开关（渲染层读取）。 */
    helpOpen: boolean;
    /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
    paused: boolean;
    /** 累计模拟秒数。 */
    time: number;
}
/** 第 level 关（0 基）需降落的架数，随关递增。 */
export declare function levelTarget(level: number): number;
/** 第 level 关（0 基）的进场间隔秒数，随关递减，下限 4.5。 */
export declare function spawnInterval(level: number): number;
/** 新建一局（第 1 关，注入 rng）。 */
export declare function createState(rng: () => number): AtcState;
/** 两航向角差归一到 [-180,180)。 */
export declare function headingDiff(a: number, b: number): number;
/**
 * 推进一帧（就地修改）：进场、移动、燃油、出界、落地计分、同层告警与
 * 坠机、过关切换。结束后（over/win）或 paused 时为空操作。
 * @param state - 游戏状态。
 * @param dt - 帧间隔秒数。
 */
export declare function step(state: AtcState, dt: number): void;
/**
 * 选中一架飞机（id 不存在则忽略）。
 * @param state - 游戏状态。
 * @param id - 目标飞机 id。
 */
export declare function selectPlane(state: AtcState, id: number): void;
/** 取消选中。 */
export declare function clearSelection(state: AtcState): void;
/**
 * 按 id 顺序循环切换选中（Tab 前进/后退）。
 * @param state - 游戏状态。
 * @param forward - true 向后一架，false 向前一架。
 */
export declare function cycleSelection(state: AtcState, forward: boolean): void;
/**
 * 对选中机转向一次（每次 15°；结束/暂停时忽略）。
 * @param state - 游戏状态。
 * @param dir - 1 右转（航向增大），-1 左转。
 */
export declare function commandTurn(state: AtcState, dir: 1 | -1): void;
/**
 * 对选中机升降一层（钳到 0-5；结束/暂停时忽略）。
 * @param state - 游戏状态。
 * @param delta - 1 爬升，-1 下降。
 */
export declare function commandAlt(state: AtcState, delta: 1 | -1): void;
/** 对选中机切换快/慢速（结束/暂停时忽略）。 */
export declare function commandSpeed(state: AtcState): void;
