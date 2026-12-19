/**
 * 松鼠藏坚果（squirrel）纯 Canvas 渲染层：俯视网格草地。
 * 顶部 HUD（关卡、阶段、已埋、已吃、饥饿条、右锚时间）与右上角 60x24
 * 「说明」按钮；中部草地上按格绘制草地、树木、老橡树树洞（家）、秋天
 * 可见的散落坚果与土堆、松鼠；冬天整片盖雪并飘雪，土堆一律不画；阶段
 * 横幅「秋」「冬」居中淡出；底部状态栏左提示 + 右锚快捷键。渲染末尾按
 * 显式阶段分支（autumn / winter / win / over / paused）绘制遮罩，最末尾
 * 绘制帮助面板与「说明」按钮。本模块纯绘制，不修改游戏逻辑状态。
 */
import { type ParticleSystem } from '../theme.ts';
import { type SquirrelState } from './engine.ts';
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
/** 顶部 HUD 面板矩形（16..556 x 10..44）。 */
export declare const HUD_RECT: Rect;
/** 右上角 60x24 说明按钮矩形（568..628 x 15..39，与 HUD 间距 12px）。 */
export declare const HELP_RECT: Rect;
/** 中部草地板矩形（16..624 x 54..382）。 */
export declare const BOARD_RECT: Rect;
/** 底部状态栏矩形（16..624 x 392..424）。 */
export declare const STATUS_RECT: Rect;
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，90..550 x 70..330）。 */
export declare const HELP_PANEL: Rect;
/** 网格在画布中的几何布局。 */
export interface GridLayout {
    /** 网格左上角 x。 */
    ox: number;
    /** 网格左上角 y。 */
    oy: number;
    /** 单格边长（px）。 */
    cell: number;
}
/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'autumn' | 'winter' | 'win' | 'over' | 'paused';
/** 渲染所需的视图状态（由 index.ts 维护）。 */
export interface SquirrelView {
    /** 是否暂停。 */
    paused: boolean;
    /** 帮助面板是否展开。 */
    helpOpen: boolean;
    /** 粒子池（埋藏、挖到坚果的特效）。 */
    particles: ParticleSystem;
    /** 累计渲染毫秒数（驱动雪花与横幅脉动）。 */
    clockMs: number;
    /** 距上一帧毫秒数（驱动粒子）。 */
    dtMs: number;
}
/**
 * 命中测试：右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中说明按钮。
 */
export declare function helpButtonHit(x: number, y: number): boolean;
/**
 * 计算当前关卡网格在 BOARD_RECT 内的居中布局。
 * @param cols - 列数。
 * @param rows - 行数。
 * @returns 网格左上角与单格尺寸。
 */
export declare function gridLayout(cols: number, rows: number): GridLayout;
/**
 * 根据逻辑状态与暂停标志解析显式渲染阶段。
 * @param state - 对局状态。
 * @param view - 视图状态。
 * @returns 当前渲染阶段。
 */
export declare function resolveRenderPhase(state: SquirrelState, view: SquirrelView): RenderPhase;
/**
 * 渲染松鼠藏坚果完整一帧。
 * 绘制顺序：背景 → HUD → 草地 → 底部状态栏 → 粒子 → 按显式阶段分支
 * （autumn / winter / win / over / paused）绘制遮罩 → 最末尾绘制帮助
 * 面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图与动画状态。
 */
export declare function renderSquirrel(ctx: CanvasRenderingContext2D, state: SquirrelState, view: SquirrelView): void;
