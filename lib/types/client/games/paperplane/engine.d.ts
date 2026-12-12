/**
 * 纸飞机游戏引擎:纯逻辑、无 DOM/canvas 依赖,可被 vitest 直接测试。
 * 侧视横向卷轴:纸飞机没有发动机,完全靠高度与空速互换(滑翔比)前行。
 * 抬头爬升但消耗空速,低头俯冲提速但损失高度;空速跌破失速阈值即失速,
 * 机头自动下压并加速下坠,直到空速回升至恢复阈值。沿途由注入的 rng 生成
 * 上升热气流柱、漂浮回形针与办公室障碍(巡逻飞鸟、天花板吊扇、办公桌)。
 * 每关限定投掷次数与目标距离:撞障碍或落地消耗一次投掷并重新起掷;
 * 单次飞抵目标距离即过关,共 5 关逐关递进。随机性全部来自注入 mulberry32。
 */
/** 障碍种类:巡逻飞鸟、天花板吊扇、地面办公桌。 */
export type ObstacleKind = 'bird' | 'fan' | 'desk';
/** 一个办公室障碍:中心坐标加包围盒(世界坐标,y 为离地高度)。 */
export interface Obstacle {
    /** 障碍种类。 */
    kind: ObstacleKind;
    /** 中心横坐标(世界像素)。 */
    x: number;
    /** 中心离地高度(世界像素,向上为正)。 */
    y: number;
    /** 包围盒宽。 */
    w: number;
    /** 包围盒高。 */
    h: number;
    /** 水平速度(px/s,仅飞鸟非零)。 */
    vx: number;
    /** 巡逻中心横坐标(仅飞鸟使用)。 */
    baseX: number;
    /** 巡逻半幅(仅飞鸟使用)。 */
    range: number;
}
/** 上升热气流柱:x ∈ [x, x + w] 且 y ∈ [y0, y1] 时提供上升气流。 */
export interface Thermal {
    /** 柱左边缘横坐标。 */
    x: number;
    /** 柱宽。 */
    w: number;
    /** 柱底离地高度。 */
    y0: number;
    /** 柱顶离地高度。 */
    y1: number;
    /** 上升气流速度(px/s)。 */
    strength: number;
}
/** 一枚漂浮在空中的回形针(收集得加分)。 */
export interface Clip {
    /** 横坐标。 */
    x: number;
    /** 离地高度。 */
    y: number;
    /** 是否已收集。 */
    taken: boolean;
}
/** 单次投掷阶段:飞行中 / 坠地或撞毁等待重掷。 */
export type Phase = 'flying' | 'down';
/** 触发投掷结束的碰撞原因(用于视觉反馈)。 */
export type CrashReason = null | 'floor' | 'bird' | 'fan' | 'desk';
/** 终局原因;null 表示仍在进行。 */
export type PaperOver = null | 'throws' | 'win';
/** 单关难度配置。 */
export interface LevelConfig {
    /** 本关目标飞行距离(逻辑像素,10px = 1m)。 */
    target: number;
    /** 本关可用投掷次数(生命)。 */
    throws: number;
    /** 巡逻飞鸟数量。 */
    birds: number;
    /** 天花板吊扇数量。 */
    fans: number;
    /** 办公桌数量。 */
    desks: number;
    /** 上升热气流柱数量。 */
    thermals: number;
    /** 热气流柱基准宽度。 */
    thermalW: number;
    /** 热气流基准上升速度(px/s)。 */
    thermalStrength: number;
    /** 回形针数量。 */
    clips: number;
}
/** 纸飞机游戏全部可测状态。 */
export interface PaperPlaneState {
    /** 飞机横坐标(世界像素,本关起点为 0)。 */
    x: number;
    /** 飞机离地高度(世界像素,0 为地面,向上为正)。 */
    y: number;
    /** 水平速度(px/s)。 */
    vx: number;
    /** 垂直速度(px/s,向上为正)。 */
    vy: number;
    /** 空速标量(px/s)。 */
    v: number;
    /** 俯仰角(弧度,正为抬头,负为低头)。 */
    pitch: number;
    /** 失速附加下沉速度(平滑值,向下为正)。 */
    sink: number;
    /** 当前是否处于失速状态。 */
    stalled: boolean;
    /** 本次失速已持续秒数。 */
    stallT: number;
    /** 本关上升热气流柱列表。 */
    thermals: Thermal[];
    /** 本关障碍列表。 */
    obstacles: Obstacle[];
    /** 本关漂浮回形针列表。 */
    clips: Clip[];
    /** 本关已收集回形针数。 */
    clipsTaken: number;
    /** 当前投掷已飞距离(像素)。 */
    dist: number;
    /** 本关已达成的最远距离(像素)。 */
    bestDist: number;
    /** 本关目标距离(像素)。 */
    target: number;
    /** 本关剩余投掷次数(含当前这次)。 */
    throws: number;
    /** 本关初始投掷上限(渲染进度点用)。 */
    maxThrows: number;
    /** 当前关号(1 起)。 */
    level: number;
    /** 累计总分。 */
    score: number;
    /** 当前投掷阶段。 */
    phase: Phase;
    /** 等待重新掷出的剩余秒数。 */
    respawn: number;
    /** 上次终止投掷的原因。 */
    lastCrash: CrashReason;
    /** 关卡开场提示条剩余秒数。 */
    flash: number;
    /** 终局原因;null 表示进行中。 */
    over: PaperOver;
    /** 暂停标记(渲染层使用,逻辑不读)。 */
    paused: boolean;
    /** 帮助面板开关(渲染层使用,逻辑不读)。 */
    help: boolean;
    /** 累计模拟秒数(用于渲染动画)。 */
    t: number;
    /** 注入的随机数发生器。 */
    rng: () => number;
    /** 本局种子(直接传入函数时为 -1)。 */
    seed: number;
}
/** 逻辑画布宽。 */
export declare const VIEW_W = 800;
/** 逻辑画布高。 */
export declare const VIEW_H = 500;
/** 地面线屏幕纵坐标(离地高度 0)。 */
export declare const FLOOR_Y = 450;
/** 天花板离地高度(逻辑像素)。 */
export declare const CEIL_ALT = 380;
/** 每次投掷起始离地高度。 */
export declare const THROW_ALT = 150;
/** 每次投掷初始空速(px/s)。 */
export declare const THROW_SPEED = 200;
/** 每次投掷初始俯仰角(弧度,略微上扬)。 */
export declare const THROW_PITCH = 0.05;
/** 重力沿航迹分量系数(px/s^2)。 */
export declare const GRAVITY = 300;
/** 寄生阻力系数(× v²),与 DRAG_B 共同决定最佳滑翔速度 175 px/s。 */
export declare const DRAG_A = 0.00062;
/** 诱导阻力系数(÷ v²)。 */
export declare const DRAG_B = 581600;
/** 最佳滑翔空速(总阻力最小、滑翔比最高约 7.8:1)。 */
export declare const BEST_GLIDE_SPEED = 175;
/** 失速空速阈值(低于即进入失速)。 */
export declare const STALL_SPEED = 86;
/** 脱离失速所需的恢复空速。 */
export declare const STALL_RECOVER = 116;
/** 失速期间的附加下沉速度(px/s)。 */
export declare const STALL_SINK = 135;
/** 失速时机头自动下压速率(rad/s)。 */
export declare const STALL_NOSE_RATE = 3;
/** 失速期间的操纵效率(0..1)。 */
export declare const STALL_CONTROL = 0.25;
/** 最大俯仰角(弧度,约 ±36°)。 */
export declare const PITCH_MAX = 0.62;
/** 满输入俯仰角速度(rad/s)。 */
export declare const PITCH_RATE = 2.5;
/** 空速上限(px/s)。 */
export declare const MAX_SPEED = 420;
/** 飞机碰撞判定盒宽。 */
export declare const PLANE_W = 22;
/** 飞机碰撞判定盒高。 */
export declare const PLANE_H = 10;
/** 收集一枚回形针的奖励分。 */
export declare const CLIP_SCORE = 50;
/** 通过单关的奖励分。 */
export declare const LEVEL_BONUS = 300;
/** 每剩余一次未使用投掷的过关额外奖励分。 */
export declare const THROW_BONUS = 40;
/** 全部 5 关通关奖励分。 */
export declare const WIN_BONUS = 1000;
/** 像素换算米的除数(10px = 1m)。 */
export declare const PX_PER_METER = 10;
/** 坠地或撞毁后到重新投掷的等待秒数。 */
export declare const RESPAWN_DELAY = 0.75;
/** 关卡开场提示条持续秒数。 */
export declare const START_FLASH = 1.8;
/** 回形针收集半径(逻辑像素)。 */
export declare const CLIP_RADIUS = 20;
/** 首个障碍距起点的安全距离(像素)。 */
export declare const FIRST_OBJECT_GAP = 360;
/** 5 关配置:目标距离、障碍密度递增,热气流逐关变窄变弱。 */
export declare const LEVELS: ReadonlyArray<LevelConfig>;
/**
 * 确定性伪随机数发生器(mulberry32)。
 * @param seed - 非负整数种子。
 * @returns 返回 [0,1) 均匀随机数的函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 将世界像素距离换算为整数米数(10px = 1m)。
 * @param px - 世界距离像素。
 * @returns 四舍五入后的米数。
 */
export declare function toMeters(px: number): number;
/**
 * 创建初始状态:飞机在关卡起点以投掷初速起飞。
 * @param seed - 整数种子或已注入的随机函数(决定热气流、障碍与回形针)。
 * @param level - 起始关号(1 起,默认 1)。
 * @returns 新建的纸飞机游戏状态。
 */
export declare function createState(seed: number | (() => number), level?: number): PaperPlaneState;
/**
 * 计算飞机当前位置所处热气流柱提供的上升速度。
 * @param state - 游戏状态。
 * @returns 叠加后的上升气流速度(px/s),不在柱内则为 0。
 */
export declare function thermalLift(state: PaperPlaneState): number;
/**
 * 检测飞机判定盒是否与任一障碍相撞。
 * @param state - 游戏状态。
 * @returns 命中的障碍对象,未相撞则 null。
 */
export declare function hitObstacle(state: PaperPlaneState): Obstacle | null;
/**
 * 立即跳过重掷等待期并重新起掷(供玩家在坠毁提示期按键加速)。
 * @param state - 游戏状态。
 */
export declare function relaunchNow(state: PaperPlaneState): void;
/**
 * 推进一帧模拟:更新时钟与巡逻飞鸟,等待期倒计时后重掷,飞行期执行物理子步。
 * @param state - 游戏状态。
 * @param dt - 帧时长(秒,内部钳制至 0..0.05)。
 * @param pitchInput - 俯仰输入(-1 低头俯冲 .. +1 抬头爬升)。
 */
export declare function step(state: PaperPlaneState, dt: number, pitchInput: number): void;
