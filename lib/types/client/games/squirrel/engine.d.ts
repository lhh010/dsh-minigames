/**
 * 松鼠藏坚果（squirrel）纯逻辑引擎：俯视网格草地上的两阶段空间记忆游戏。
 * 秋天阶段限时把散落在树旁的坚果（一次最多携带一颗）走格拾取，按空格
 * 埋进脚下形成土堆；埋够配额或秋时耗尽即入冬。冬天阶段大雪抹平一切
 * 视觉差异，土堆全部不可见，饥饿条持续下降：凭记忆走回埋藏格按空格
 * 挖出坚果吃掉（回满饥饿并得分），空挖一格同样消耗挖掘时长；吃完全部
 * 埋藏的坚果后走回老橡树树洞（家格）过关。饥饿耗尽、总时钟耗尽或入冬
 * 时一颗未埋均判失败。共 5 关：地图渐大、配额渐多、饥饿渐快、挖掘渐慢。
 * 本模块无 DOM、无定时器、无全局随机，所有随机性来自注入的 mulberry32，
 * 同种子逐步重放完全确定。
 */
/** 逻辑画布宽。 */
export declare const VIEW_W = 640;
/** 逻辑画布高。 */
export declare const VIEW_H = 436;
/** 总关数。 */
export declare const LEVEL_COUNT = 5;
/** 单关难度配置。 */
export interface LevelConfig {
    /** 1 基关卡号。 */
    level: number;
    /** 网格列数。 */
    cols: number;
    /** 网格行数。 */
    rows: number;
    /** 场上树木数（既是坚果出生点也是移动障碍）。 */
    trees: number;
    /** 秋天阶段时限（秒）。 */
    autumn: number;
    /** 本关需埋下（并在冬天吃回）的坚果数。 */
    quota: number;
    /** 饥饿条满值（秒），吃一颗坚果回满。 */
    hunger: number;
    /** 单次挖掘耗时（秒），挖中与挖空相同。 */
    dig: number;
    /** 本关总时钟（秒，秋天与冬天共用）。 */
    total: number;
}
/** 五关配置：网格 10x7 → 12x9，配额 4 → 7，饥饿更快，挖掘更慢。 */
export declare const LEVELS: readonly LevelConfig[];
/** 一次格子移动后的最短移动间隔（秒），按住方向键约 8 格/秒。 */
export declare const MOVE_CD = 0.12;
/** 每关在配额之外额外多撒的坚果数（总数 = 配额 + 3，供玩家挑选）。 */
export declare const NUT_EXTRA = 3;
/** 埋下一颗坚果的得分。 */
export declare const BURY_SCORE = 5;
/** 吃掉一颗坚果的基础得分。 */
export declare const EAT_SCORE = 15;
/** 吃掉一颗坚果随关卡递增的得分系数。 */
export declare const EAT_LEVEL_SCORE = 3;
/** 过关基础得分。 */
export declare const CLEAR_SCORE = 30;
/** 过关随关卡递增的得分系数。 */
export declare const CLEAR_LEVEL_SCORE = 5;
/** 记忆奖励满分（过关结算时空挖每格扣 MEMORY_PENALTY，扣到 0 为止）。 */
export declare const MEMORY_BONUS = 50;
/** 每次空挖扣除的过关记忆奖励。 */
export declare const MEMORY_PENALTY = 10;
/** 移动方向。 */
export type Dir = 'up' | 'down' | 'left' | 'right';
/** 阶段：秋天 / 冬天 / 失败 / 通关。 */
export type Phase = 'autumn' | 'winter' | 'over' | 'win';
/** 失败原因：无 / 饿晕 / 超时 / 入冬未埋。 */
export type FailReason = '' | 'starve' | 'timeout' | 'nothing';
/** 单格状态。 */
export interface SquirrelCell {
    /** 地形：草地可通行，树阻挡，家为老橡树树洞（起点与过关点）。 */
    kind: 'grass' | 'tree' | 'home';
    /** 秋天散落在这格上的可见坚果。 */
    nut: boolean;
    /** 这格是否埋有坚果的土堆（冬天不可见，挖开即得坚果）。 */
    mound: boolean;
}
/** 每帧输入：move 为按住的方向（null 不动），act 为本帧按下空格的边沿。 */
export interface SquirrelInput {
    move: Dir | null;
    act: boolean;
}
/** 游戏状态（全部字段就地演化）。 */
export interface SquirrelState {
    /** 注入的伪随机源。 */
    rng: () => number;
    /** 网格列数 / 行数。 */
    cols: number;
    rows: number;
    /** 网格，下标 [y][x]。 */
    grid: SquirrelCell[][];
    /** 家格（老橡树树洞）坐标。 */
    home: {
        x: number;
        y: number;
    };
    /** 松鼠位置与朝向（face 1 朝右，-1 朝左，仅渲染使用）。 */
    squirrel: {
        x: number;
        y: number;
        carrying: boolean;
        face: 1 | -1;
    };
    /** 当前阶段。 */
    phase: Phase;
    /** 当前关（0 基）。 */
    level: number;
    /** 本关需埋的坚果数（配额）。 */
    quota: number;
    /** 秋天已埋土堆数。 */
    buried: number;
    /** 冬天已吃坚果数。 */
    eaten: number;
    /** 冬天需吃总数（入冬时的土堆数）。 */
    target: number;
    /** 饥饿条剩余秒数（仅冬天消耗，吃坚果回满）。 */
    hunger: number;
    /** 饥饿条满值秒数。 */
    hungerLimit: number;
    /** 秋天阶段剩余秒数。 */
    autumnLeft: number;
    /** 秋天阶段总时长秒数。 */
    autumnLimit: number;
    /** 单次挖掘耗时秒数。 */
    digTime: number;
    /** 本关总时钟剩余秒数。 */
    clock: number;
    /** 冬天空挖次数（过关时扣记忆奖励）。 */
    emptyDigs: number;
    /** 挖掘进行中剩余秒数（>0 时不能移动）。 */
    busy: number;
    /** 正在挖掘的格子（挖掘结束在此格结算）。 */
    digAt: {
        x: number;
        y: number;
    } | null;
    /** 移动冷却剩余秒数。 */
    moveCd: number;
    /** 累计得分（跨关累计）。 */
    score: number;
    /** 累计模拟秒数（跨关累计，不随关卡重置）。 */
    time: number;
    /** 最近一次过关/通关时的总时钟剩余秒数（用于胜率余量统计）。 */
    clearMargin: number;
    /** 失败原因。 */
    failReason: FailReason;
    /** 关卡/换季横幅文案。 */
    banner: string;
    /** 横幅剩余秒数。 */
    bannerTimer: number;
    /** 状态栏提示文案。 */
    notice: string;
    /** 提示剩余秒数。 */
    noticeTimer: number;
    /** 帮助面板开关（渲染层读取）。 */
    helpOpen: boolean;
    /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
    paused: boolean;
    /** 是否已结束（over 或 win）。 */
    over: boolean;
}
/** mulberry32 伪随机数生成器：小而快，同 seed 序列确定。 */
export declare function mulberry32(seed: number): () => number;
/** 读出阶段（避免就地修改 phase 后在同函数内被类型收窄为旧字面量）。 */
export declare function readPhase(s: SquirrelState): Phase;
/**
 * 新建一局（第 1 关，注入 rng）。
 * @param rng - 注入的伪随机源（建议 mulberry32）。
 * @returns 初始游戏状态。
 */
export declare function createState(rng: () => number): SquirrelState;
/**
 * 松鼠当前是否站在家格（老橡树树洞）上。
 * @param s - 游戏状态。
 * @returns 是否在家格。
 */
export declare function atHome(s: SquirrelState): boolean;
/**
 * 朝某方向移动一格：越界或撞树不做事；秋天走到散落坚果上且空手时自动拾取
 * （每次最多携带一颗，携带中踩过坚果不拾取）。水平移动同步朝向。
 * @param s - 游戏状态（就地修改）。
 * @param dir - 移动方向。
 * @returns 是否真的移动了。
 */
export declare function tryMove(s: SquirrelState, dir: Dir): boolean;
/**
 * 埋下携带的坚果：要求秋天阶段、手里有坚果，且脚下为无坚果无土堆的草地
 * （家格与树格不可埋）。成功后形成土堆并计分。
 * @param s - 游戏状态（就地修改）。
 * @returns 是否埋下成功。
 */
export declare function buryNut(s: SquirrelState): boolean;
/**
 * 开始挖掘脚下格子（仅冬天，挖掘中不可再挖/移动）：立即进入忙碌 digTime
 * 秒，结束时在开始格结算——有土堆则吃掉坚果回满饥饿，无土堆记一次空挖。
 * @param s - 游戏状态（就地修改）。
 * @returns 是否成功开始挖掘。
 */
export declare function startDig(s: SquirrelState): boolean;
/**
 * 推进模拟一帧：时钟与计时器流逝；挖掘忙碌则倒计时并在结束时结算；否则
 * 处理移动（含拾取）与空格动作（秋天埋、冬天挖）；随后秋天做入冬判定、
 * 冬天做饥饿与到家过关判定；最后做总时钟超时判定。非对局阶段直接返回。
 * @param s - 游戏状态（就地修改）。
 * @param dt - 步长秒数。
 * @param input - 本帧输入。
 */
export declare function step(s: SquirrelState, dt: number, input: SquirrelInput): void;
