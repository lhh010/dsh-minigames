/**
 * 夜巡手电（nightwatch）纯 Canvas 渲染层：夜班货场俯视图。
 * 顶部 HUD（关卡、已抓、被盗、右锚得分）与右上角 60x24「说明」按钮；
 * 左侧 9x7 货场（地面格、墙、箱子、手电 90° 光锥、保安、小偷）；右侧
 * 上中下三联卡片（手电电量表、抓捕要领、图例）；底部状态栏。
 * 渲染末尾按显式状态分支绘制遮罩（playing / paused / clear / win / lose / help），
 * 帮助面板（15-16px，8 行）与「说明」按钮永远画在最顶层。本模块纯绘制，
 * 不持有或修改游戏逻辑状态，不含反引号模板字符串。
 */
import { type ParticleSystem } from '../theme.ts';
import { type NightwatchState } from './engine.ts';
/** 逻辑画布宽度（px）。 */
export declare const VIEW_W = 720;
/** 逻辑画布高度（px）。 */
export declare const VIEW_H = 520;
/** 逻辑矩形描述。 */
export interface Rect {
    /** 左上角 x。 */
    x: number;
    /** 左上角 y。 */
    y: number;
    /** 宽度。 */
    w: number;
    /** 高度。 */
    h: number;
}
/**
 * 全部常驻 UI 与模态帮助面板矩形表（常驻矩形两两互不重叠）。
 * 顶带：hud 16..632 x 10..44，help 644..704 x 15..39（净距 12px）。
 * 中带：site 16..520 x 54..470；battery 528..704 x 54..166；tips 528..704 x 178..340；
 * legend 528..704 x 352..470（与 site 净距 8px，彼此净距 12px）。
 * 底带：status 16..704 x 480..510（与中带净距 10px）。
 * 模态：helpPanel 70..650 x 84..436，仅 helpOpen 时绘于最顶层并遮罩全屏。
 */
export declare const UI_RECTS: {
    readonly hud: {
        readonly x: 16;
        readonly y: 10;
        readonly w: 616;
        readonly h: 34;
    };
    readonly help: {
        readonly x: 644;
        readonly y: 15;
        readonly w: 60;
        readonly h: 24;
    };
    readonly site: {
        readonly x: 16;
        readonly y: 54;
        readonly w: 504;
        readonly h: 416;
    };
    readonly battery: {
        readonly x: 528;
        readonly y: 54;
        readonly w: 176;
        readonly h: 112;
    };
    readonly tips: {
        readonly x: 528;
        readonly y: 178;
        readonly w: 176;
        readonly h: 162;
    };
    readonly legend: {
        readonly x: 528;
        readonly y: 352;
        readonly w: 176;
        readonly h: 118;
    };
    readonly status: {
        readonly x: 16;
        readonly y: 480;
        readonly w: 688;
        readonly h: 30;
    };
    readonly helpPanel: {
        readonly x: 70;
        readonly y: 84;
        readonly w: 580;
        readonly h: 352;
    };
};
/** 货场网格在画布中的几何布局。 */
export interface GridLayout {
    /** 网格左上角 x。 */
    ox: number;
    /** 网格左上角 y。 */
    oy: number;
    /** 单格边长（px）。 */
    cell: number;
}
/** 渲染层使用的显式阶段枚举（含暂停态与帮助态）。 */
export type RenderPhase = 'playing' | 'paused' | 'clear' | 'win' | 'lose' | 'help';
/** 渲染所需的视图状态（由 index.ts 维护）。 */
export interface NightwatchView {
    /** 是否暂停。 */
    paused: boolean;
    /** 帮助面板是否展开（展开时逻辑层同时冻结）。 */
    helpOpen: boolean;
    /** 粒子池（抓捕与失窃特效）。 */
    particles: ParticleSystem;
    /** 距上一帧毫秒数（驱动粒子与光晕脉动）。 */
    dtMs: number;
    /** 累计渲染毫秒数（驱动光锥呼吸）。 */
    clockMs: number;
}
/**
 * 命中测试：右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中说明按钮。
 */
export declare function helpButtonHit(x: number, y: number): boolean;
/**
 * 货场 9x7 网格在 site 卡片内的居中布局（固定单格 52px）。
 * @returns 网格左上角与单格尺寸。
 */
export declare function gridLayout(): GridLayout;
/**
 * 某格在画布中的中心像素坐标。
 * @param x - 格列。
 * @param y - 格行。
 * @returns 格中心坐标。
 */
export declare function cellCenter(x: number, y: number): {
    px: number;
    py: number;
};
/**
 * 根据逻辑状态与视图标志解析显式渲染阶段。
 * @param state - 对局状态。
 * @param view - 视图状态。
 * @returns 当前渲染阶段。
 */
export declare function resolveRenderPhase(state: NightwatchState, view: NightwatchView): RenderPhase;
/**
 * 渲染夜巡手电完整一帧。
 * 绘制顺序：背景 → HUD → 货场 → 右侧三联卡片 → 底部状态栏 → 粒子 →
 * 按显式阶段分支（playing / paused / clear / win / lose / help）绘制遮罩 →
 * 最末尾绘制帮助面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图与动画状态。
 */
export declare function renderNightwatch(ctx: CanvasRenderingContext2D, state: NightwatchState, view: NightwatchView): void;
