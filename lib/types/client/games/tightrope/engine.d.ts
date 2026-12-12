/**
 * 走钢丝游戏引擎：纯逻辑、无 DOM/canvas 依赖，可被 vitest 直接测试。
 * 侧视物理：身体倾角是一根倒立摆——重力持续放大倾角，A/D 或左右方向键
 * 施加矫正力矩，倾角超过本关摔倒阈值即掉下钢丝（扣一命）。行走自动
 * 前进，每落一步给倾角速度一次随机小踢；按住 Shift 切换小碎步，晃动
 * 减半但移速放慢、消耗更多时间。阵风由注入的 mulberry32 随机触发，
 * 提前 0.6 秒由风旗与箭头预警；第 3 关起阵风为来回换向的移动阵风，
 * 需要随风向交替反压与控步。抵达对岸平台即过关，共 5 关，每关限时。
 */
/** 逻辑画布尺寸（像素）。 */
export declare const VIEW_W = 720;
export declare const VIEW_H = 400;
/** 钢丝纵坐标（逻辑像素，y 向下）。 */
export declare const ROPE_Y = 264;
/** 两岸平台宽度（世界像素）；左平台占 [-PLATFORM_W, 0]，右平台占 [len, len + PLATFORM_W]。 */
export declare const PLATFORM_W = 84;
/** 行人起步位置（世界像素，0 为钢丝左端）。 */
export declare const START_X = 6;
/** 倒立摆重力系数（弧度/秒²，作用于 sin(lean)）。 */
export declare const GRAVITY = 3;
/** 满力矩输入对应的角加速度（弧度/秒²）。 */
export declare const TORQUE = 4.8;
/** 倾角速度阻尼系数（1/秒）。 */
export declare const DAMPING = 0.9;
/** 风力到角加速度的换算系数。 */
export declare const WIND_GAIN = 1;
/** 阵风预警时长（秒）：提前 0.6 秒预警，结束后风力正式作用。 */
export declare const WARN_S = 0.6;
/** 开局或重新上绳后到第一次预警的间隔（秒）。 */
export declare const FIRST_GAP_S = 1.4;
/** 摔倒动画持续时长（毫秒）。 */
export declare const FALL_MS = 900;
/** 到达对岸后的过关停顿时长（毫秒）。 */
export declare const CLEAR_MS = 900;
/** 正常行走基准速度（世界像素/秒）。 */
export declare const BASE_SPEED = 72;
/** 小碎步（按住 Shift）速度系数。 */
export declare const CAREFUL_SPEED_FACTOR = 0.45;
/** 小碎步（按住 Shift）落步晃动系数。 */
export declare const CAREFUL_KICK_FACTOR = 0.45;
/** 单步跨度（世界像素）。 */
export declare const STRIDE = 24;
/** 移动阵风的角频率（弧度/秒），半周期约 0.7 秒换向。 */
export declare const WAVE_FREQ: number;
/** 起始生命数。 */
export declare const START_LIVES = 3;
/** 摔倒后退回的安全距离（世界像素）。 */
export declare const FALL_BACK_PX = 90;
/** 每前进多少世界像素记 1 分。 */
export declare const SCORE_PER_PX = 8;
/** 每过一关的基础奖励分。 */
export declare const CLEAR_BONUS = 100;
/** 全部 5 关通关的额外奖励分。 */
export declare const WIN_BONUS = 300;
/** 单关难度配置。 */
export interface LevelConfig {
    /** 钢丝总长（世界像素）。 */
    len: number;
    /** 本关限时（秒）。 */
    time: number;
    /** 阵风角加速度峰值（弧度/秒²）。 */
    gust: number;
    /** 阵风持续时长下限（秒）。 */
    blowMin: number;
    /** 阵风持续时长上限（秒）。 */
    blowMax: number;
    /** 摔倒倾角阈值（弧度），超出即摔落。 */
    fall: number;
    /** 每落一步对倾角速度的最大随机踢动（弧度/秒）。 */
    kick: number;
    /** 是否为第 3 关起出现的移动换向阵风。 */
    movingGust: boolean;
    /** 两次阵风之间的安静间隔下限（秒，不含预警）。 */
    gapMin: number;
    /** 两次阵风之间的安静间隔上限（秒，不含预警）。 */
    gapMax: number;
}
/** 五关难度表：钢丝更长、阵风更强、摔倒阈值更窄，第 3 关起启用移动阵风。 */
export declare const LEVELS: readonly LevelConfig[];
/** 阵风状态机阶段：idle 平静等待，warn 提前 0.6 秒预警，blow 正在吹风。 */
export type GustPhase = 'idle' | 'warn' | 'blow';
/** 行人阶段：walk 在绳上行走，fall 摔落动画中，clear 抵岸过关停顿。 */
export type WalkPhase = 'walk' | 'fall' | 'clear';
/** 结束原因；null 表示游戏仍在进行。 */
export type TightropeOver = null | 'lives' | 'timeout' | 'win';
/** 每帧输入。 */
export interface TightropeInput {
    /** 矫正力矩，范围 [-1, 1]；负值向左推，正值向右推。 */
    torque: number;
    /** 是否按住 Shift 走小碎步（减晃但降速）。 */
    careful: boolean;
}
/** 走钢丝完整可测状态。 */
export interface TightropeState {
    /** 注入的确定性随机源（返回 0..1）。 */
    rng: () => number;
    /** 当前局种子。 */
    seed: number;
    /** 行人在钢丝上的水平坐标（世界像素，0 为起点，cfg.len 为对岸）。 */
    x: number;
    /** 身体倾角（弧度，正为右倾，负为左倾）。 */
    lean: number;
    /** 身体倾角速度（弧度/秒）。 */
    leanVel: number;
    /** 当前风力角加速度（弧度/秒²），非吹风期为 0。 */
    wind: number;
    /** 当前或即将到来的风向符号（-1 左，0 无，1 右）。 */
    windDir: number;
    /** 本次阵风起吹时的初始方向（-1 或 1，用于移动阵风与预警对齐）。 */
    gustInitDir: number;
    /** 阵风阶段。 */
    gustPhase: GustPhase;
    /** 当前阵风阶段剩余时间（秒）。 */
    gustT: number;
    /** 本次阵风预计持续时长（秒）。 */
    blowLen: number;
    /** 本次阵风已吹时长（秒）。 */
    blowT: number;
    /** 移动阵风进度 0..1（供渲染绘制扫过钢丝的风带）。 */
    gustProgress: number;
    /** 步态相位 0..1，每满 1 落一步并产生小晃动。 */
    stepPhase: number;
    /** 当前是否处于小碎步状态（供渲染区分步态）。 */
    careful: boolean;
    /** 当前施加的矫正力矩 -1..1（供渲染表现平衡杆倾角）。 */
    lastTorque: number;
    /** 行人阶段。 */
    phase: WalkPhase;
    /** 摔倒或过关停顿剩余时长（毫秒）。 */
    phaseT: number;
    /** 摔倒时的方向（-1 左摔，1 右摔）。 */
    fallDir: number;
    /** 当前关卡（1..5）。 */
    level: number;
    /** 剩余生命数。 */
    lives: number;
    /** 本关剩余时间（秒）。 */
    time: number;
    /** 累计得分（展示时向下取整）。 */
    score: number;
    /** 本局累计摔落次数。 */
    falls: number;
    /** 结束原因，null 为进行中。 */
    over: TightropeOver;
    /** 暂停标记（渲染与输入层读取）。 */
    paused: boolean;
    /** 帮助面板开关（渲染与输入层读取）。 */
    help: boolean;
}
/**
 * mulberry32 伪随机数生成器：同种子序列确定，返回 [0, 1)。
 * @param seed - 整数种子。
 * @returns 每次调用返回 [0, 1) 浮点数的函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 读取状态当前关卡对应的难度配置。
 * @param state - 对局状态。
 * @returns 当前关的 {@link LevelConfig}。
 */
export declare function levelConfig(state: TightropeState): LevelConfig;
/**
 * 创建一局走钢丝初始状态。
 * @param seed - 随机种子，默认 1。
 * @param level - 起始关卡（1..5，越界时自动钳制），默认 1。
 * @param rng - 可选注入的随机源函数，默认使用 mulberry32(seed)。
 * @returns 初始化完成的对局状态。
 */
export declare function createState(seed?: number, level?: number, rng?: () => number): TightropeState;
/**
 * 推进一帧模拟；游戏已结束或已暂停时不做修改。
 * @param state - 对局状态（原地更新）。
 * @param dt - 步长（秒，内部钳制到 [0, 0.05]）。
 * @param input - 本帧玩家输入（矫正力矩与小碎步开关）。
 */
export declare function step(state: TightropeState, dt: number, input: TightropeInput): void;
