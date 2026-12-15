import { type FireflyState } from './engine.ts';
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
/** 顶部 HUD 面板矩形（12..644 x 10..44）。 */
export declare const HUD_RECT: Rect;
/** 右上角 60x24 说明按钮矩形（656..716 x 10..34，与 HUD 间距 12px）。 */
export declare const HELP_RECT: Rect;
/** 底部状态栏矩形（12..716 x 446..470）。 */
export declare const STATUS_RECT: Rect;
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，40..680 x 60..420）。 */
export declare const HELP_PANEL: Rect;
/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'playing' | 'paused' | 'over' | 'win';
/**
 * 命中测试：右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中说明按钮。
 */
export declare function helpButtonHit(x: number, y: number): boolean;
/**
 * 根据逻辑状态解析显式渲染阶段。
 * @param state - 对局状态。
 * @returns 当前渲染阶段。
 */
export declare function resolveRenderPhase(state: FireflyState): RenderPhase;
/**
 * 渲染萤火虫完整一帧。
 * 绘制顺序：背景 → HUD → 池塘 → 灯笼 → 青蛙 → 萤火虫 → 诱饵 → 状态栏 →
 * 按显式阶段分支（playing / paused / over / win）绘制遮罩 → 最末尾绘制帮助
 * 面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态（含 paused / helpOpen 渲染标记）。
 */
export declare function renderFirefly(ctx: CanvasRenderingContext2D, state: FireflyState): void;
