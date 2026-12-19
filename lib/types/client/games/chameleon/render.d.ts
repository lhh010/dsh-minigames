import { type ChameleonState } from './engine.ts';
/** 逻辑矩形描述。 */
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** 顶部 HUD 面板矩形（12..556 x 10..44）。 */
export declare const HUD_RECT: Rect;
/** 右上角 60x24 说明按钮矩形（568..628 x 10..34，与 HUD 水平间距 12px）。 */
export declare const HELP_RECT: Rect;
/** 花园棋盘矩形（16..496 x 52..372，12x8 地块、每块 40px）。 */
export declare const BOARD_RECT: Rect;
/** 肤色键位卡矩形（504..628 x 52..372，与棋盘水平间距 8px）。 */
export declare const LEGEND_RECT: Rect;
/** 底部状态栏矩形（12..628 x 380..404）。 */
export declare const STATUS_RECT: Rect;
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，40..600 x 60..380）。 */
export declare const HELP_PANEL: Rect;
/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over';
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
export declare function resolveRenderPhase(state: ChameleonState): RenderPhase;
/**
   * 渲染变色龙完整一帧。
   * 绘制顺序：背景 → HUD → 棋盘 → 肤色键位卡 → 虫子 → 老鹰 → 变色龙 →
   * 横幅 → 状态栏 → 按显式阶段分支（playing / paused / win / over）绘制
   * 遮罩 → 最末尾绘制帮助面板（help 分支）与 60x24「说明」按钮。
   * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
   * @param state - 当前纯逻辑状态（含 paused / helpOpen 渲染标记）。
   */
export declare function renderChameleon(ctx: CanvasRenderingContext2D, state: ChameleonState): void;
