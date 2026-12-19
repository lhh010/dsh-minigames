/**
 * 滚铁环纯逻辑：俯视赛道，铁环沿赛道向右滚动。滚动摩擦持续消耗前进
 * 速度，W / ↑ 给一次推环冲量（带冷却）；A / D 向两侧搬环——搬环在产生
 * 横向速度的同时按「速度 × 打方向」的比例累积倾角，方向回中后倾角缓慢
 * 自动回正；速度低于下限时铁环自己打晃（倾角自增）。|倾角| ≥ 1 即倒环：
 * 扣一个备用环并回到最近一次干净穿过的桩门。桩门约每 145px 一对木桩：
 * 从中间穿过得分并加少量时间，蹭到木桩倾角骤增；水坑让环额外减速；
 * 侧风持续把环往一侧推（换风时提示）；压到路缘同样会打歪环。限时内
 * 冲过终点进入下一关，共 5 关（赛道更长、门更窄、水坑更多、风更强）；
 * 3 个备用环或时间耗尽即失败。全部随机来自注入的 rng（mulberry32），
 * 同种子逐步重放完全确定。时间单位秒，坐标为世界像素。
 */
/** 逻辑画布宽（px）。 */
export declare const VIEW_W = 720;
/** 逻辑画布高（px）。 */
export declare const VIEW_H = 400;
/** 赛道半宽：横向位置 y ∈ [-LANE_HALF, LANE_HALF]。 */
export declare const LANE_HALF = 96;
/** 铁环半径（px）。 */
export declare const HOOP_R = 9;
/** 木桩半径（px）。 */
export declare const PEG_R = 4;
/** 铁环与木桩互蹭的最小半间距：|y - 开口中心| 不超过它才算干净穿门。 */
export declare const SAFE_PASS: number;
/** 备用环总数（倒满 3 次即失败）。 */
export declare const MAX_HOOPS = 3;
/** 关卡总数。 */
export declare const LEVEL_COUNT = 5;
/** 滚动摩擦系数（1/秒，前进速度按比例衰减）。 */
export declare const FRICTION = 0.42;
/** 水坑附加摩擦（1/秒，入坑后叠加）。 */
export declare const PUDDLE_FRICTION = 1.6;
/** 单次推环冲量（px/s）。 */
export declare const PUSH_IMPULSE = 150;
/** 推环冷却（秒）。 */
export declare const PUSH_COOLDOWN = 0.34;
/** 前进速度上限（px/s）。 */
export declare const V_MAX = 380;
/** 起步前进速度（px/s）。 */
export declare const START_VX = 220;
/** 倒环复活时的前进速度（px/s）。 */
export declare const RESPAWN_VX = 175;
/** 低于此速度（px/s）铁环开始打晃。 */
export declare const MIN_ROLL = 130;
/** 搬环横向加速度（px/s²）。 */
export declare const STEER_ACCEL = 400;
/** 横向速度阻尼（1/秒）。 */
export declare const LAT_DAMP = 2.6;
/** 满速满打方向时的倾角累积率（1/秒）。 */
export declare const TILT_RATE = 0.62;
/** 倾角累积的参考速度（px/s）。 */
export declare const V_REF = 260;
/** 方向回中后倾角的自动回正率（1/秒）。 */
export declare const RIGHT_RATE = 1.3;
/** 失速打晃时残余的回正率（1/秒，远小于 RIGHT_RATE，打晃才会失控）。 */
export declare const SLOW_RIGHT_RATE = 0.12;
/** 完全失速时的打晃倾角累积率（1/秒）。 */
export declare const WOBBLE_RATE = 0.5;
/** 蹭到木桩的倾角骤增量。 */
export declare const PEG_TILT = 0.45;
/** 压到路缘的倾角骤增量。 */
export declare const CURB_TILT = 0.35;
/** 倒环判定阈值：|倾角| ≥ 1。 */
export declare const FALL_TILT = 1;
/** 首道桩门的前进位置（px，起点留约 1.2 秒调整）。 */
export declare const FIRST_GATE_X = 300;
/** 桩门间距（px）。 */
export declare const GATE_SPACING = 145;
/** 穿门得分。 */
export declare const GATE_SCORE = 10;
/** 穿门加时（秒）。 */
export declare const GATE_BONUS = 1.2;
/** 冲线基础奖励分（另加 12 × 关卡序号）。 */
export declare const FINISH_BONUS = 60;
/** 单关难度配置。 */
export interface LevelConfig {
    /** 赛道总长（px），冲过即过关。 */
    length: number;
    /** 桩门半开口（px）：两根木桩位于开口中心 ± half。 */
    halfGap: number;
    /** 水坑数量。 */
    puddles: number;
    /** 侧风加速度峰值（px/s²，0 表示本关无风）。 */
    windMax: number;
    /** 本关限时（秒）。 */
    time: number;
}
/** 一道桩门：两根木桩夹一条可通过的开口。 */
export interface Gate {
    /** 门所在的前进位置（px）。 */
    x: number;
    /** 开口中心的横向位置。 */
    gapY: number;
    /** 半开口（px）。 */
    half: number;
    /** 是否已经越过（穿过或蹭桩都算越过，只有干净穿过才计分）。 */
    passed: boolean;
}
/** 一个水坑：矩形区域，进入后前进速度额外衰减。 */
export interface Puddle {
    /** 前进位置（px，中心）。 */
    x: number;
    /** 横向位置（px，中心）。 */
    y: number;
    /** 前进方向宽（px）。 */
    w: number;
    /** 横向高（px）。 */
    h: number;
}
/** 对局阶段：进行中 / 失败 / 通关。 */
export type Phase = 'playing' | 'over' | 'win';
/** 滚铁环对局状态（纯逻辑，渲染层只读）。 */
export interface HoopRollingState {
    /** 注入的伪随机源。 */
    rng: () => number;
    /** 当前关（0 基）。 */
    level: number;
    /** 前进位置（px）。 */
    x: number;
    /** 横向位置（px，0 为赛道中线）。 */
    y: number;
    /** 前进速度（px/s）。 */
    vx: number;
    /** 横向速度（px/s）。 */
    vy: number;
    /** 倾角（归一化，|倾角| ≥ 1 倒环）。 */
    tilt: number;
    /** 当前搬环方向：-1 上侧 / 0 回中 / 1 下侧（俯视，+y 向下）。 */
    steer: -1 | 0 | 1;
    /** 剩余备用环数。 */
    hoops: number;
    /** 本关桩门（按 x 升序）。 */
    gates: Gate[];
    /** 本关水坑。 */
    puddles: Puddle[];
    /** 当前侧风加速度（px/s，正值把环往 +y 推）。 */
    wind: number;
    /** 距下一次换风的秒数。 */
    windTimer: number;
    /** 打晃方向（倾角恰为 0 时使用）。 */
    wobbleDir: 1 | -1;
    /** 本关剩余秒数。 */
    time: number;
    /** 得分。 */
    score: number;
    /** 推环冷却剩余秒数。 */
    pushCd: number;
    /** 复活点：最近一次干净穿过桩门的位置（无则起点）。 */
    respawnX: number;
    respawnY: number;
    /** 是否已结束（失败或通关）。 */
    over: boolean;
    /** 阶段。 */
    phase: Phase;
    /** 关卡横幅文案。 */
    banner: string;
    /** 横幅剩余秒数。 */
    bannerTimer: number;
    /** 提示文案（换风 / 蹭桩 / 倒环等）。 */
    notice: string;
    /** 提示剩余秒数。 */
    noticeTimer: number;
    /** 帮助面板开关（渲染层读取）。 */
    helpOpen: boolean;
    /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
    paused: boolean;
    /** 累计模拟秒数。 */
    elapsed: number;
}
/** mulberry32 伪随机数生成器：小而快，同 seed 序列确定。 */
export declare function mulberry32(seed: number): () => number;
/** 第 level 关（0 基）难度配置：更长、更窄、更多水坑、更强风。 */
export declare function levelConfig(level: number): LevelConfig;
/** 读出阶段（避免就地修改 phase 后在同一函数内被类型收窄为旧字面量）。 */
export declare function readPhase(s: HoopRollingState): Phase;
/** 铁环中心是否落在某个水坑内。 */
export declare function inPuddle(s: HoopRollingState): boolean;
/** 新建一局（第 1 关，注入 rng）。 */
export declare function createState(rng: () => number): HoopRollingState;
/** 下一道尚未越过的桩门（铁环始终朝它瞄准）。 */
export declare function nextGate(s: HoopRollingState): Gate | null;
/**
 * 推环：加一次前进冲量，冷却未到或已结束则无效。
 * @param s - 对局状态（就地修改）。
 * @returns 是否成功推到。
 */
export declare function push(s: HoopRollingState): boolean;
/**
 * 搬环：设置当前打方向（-1 / 0 / 1），每帧由 step 消费。
 * @param s - 对局状态（就地修改）。
 * @param dir - -1 往上侧搬，1 往下侧搬，0 回中。
 */
export declare function steer(s: HoopRollingState, dir: -1 | 0 | 1): void;
/**
 * 推进模拟一帧：限时倒计时、换风、搬环与倾角、打晃、摩擦、位移、
 * 路缘、桩门结算、倒环判定与冲线。非进行中阶段直接返回。
 * @param s - 对局状态（就地修改）。
 * @param dt - 步长秒数。
 */
export declare function step(s: HoopRollingState, dt: number): void;
