import { type DumplingState } from './engine.ts';
/** 顶部 HUD 条矩形。 */
export declare const HUD_RECT: {
    readonly x: 16;
    readonly y: 10;
    readonly w: 556;
    readonly h: 34;
};
/** 右上角 60x24 说明按钮矩形。 */
export declare const HELP_RECT: {
    readonly x: 584;
    readonly y: 15;
    readonly w: 60;
    readonly h: 24;
};
/** 左侧挤馅计卡片矩形。 */
export declare const FILL_RECT: {
    readonly x: 16;
    readonly y: 54;
    readonly w: 120;
    readonly h: 250;
};
/** 中间案台（饺子）矩形。 */
export declare const BOARD_RECT: {
    readonly x: 148;
    readonly y: 54;
    readonly w: 300;
    readonly h: 250;
};
/** 右侧订单队列卡片矩形。 */
export declare const QUEUE_RECT: {
    readonly x: 460;
    readonly y: 54;
    readonly w: 164;
    readonly h: 250;
};
/** 底部捏褶轨道矩形。 */
export declare const TRACK_RECT: {
    readonly x: 148;
    readonly y: 316;
    readonly w: 300;
    readonly h: 22;
};
/** 底部状态栏矩形。 */
export declare const STATUS_RECT: {
    readonly x: 16;
    readonly y: 346;
    readonly w: 608;
    readonly h: 40;
};
/** 帮助覆盖面板矩形（仅 helpOpen 时绘于最顶层）。 */
export declare const HELP_PANEL: {
    readonly x: 70;
    readonly y: 60;
    readonly w: 500;
    readonly h: 280;
};
/** 渲染层显式阶段分支。 */
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over';
/** 视图态：暂停 / 帮助面板开关与累计毫秒（驱动扫动光标与闪光）。 */
export interface DumplingView {
    /** 是否暂停。 */
    paused: boolean;
    /** 帮助面板是否展开。 */
    helpOpen: boolean;
    /** 累计渲染毫秒数。 */
    clockMs: number;
}
/** 判定逻辑坐标是否落在说明按钮内。 */
export declare function helpButtonHit(x: number, y: number): boolean;
/** 判定逻辑坐标是否落在案台内。 */
export declare function boardHit(x: number, y: number): boolean;
/** 判定逻辑坐标是否落在捏褶轨道内（含上方光标区域）。 */
export declare function trackHit(x: number, y: number): boolean;
/** 由逻辑阶段与视图态解析显式渲染分支。 */
export declare function resolveRenderPhase(state: DumplingState, view: DumplingView): RenderPhase;
/**
 * 渲染包饺子完整一帧。
 * 绘制顺序：背景 → HUD → 挤馅计 → 案台 → 订单队列 → 捏褶轨道 → 状态栏 → 横幅 →
   按显式阶段分支（playing / paused / win / over）绘制遮罩 → 最末尾绘制帮助面板
   （helpOpen 时）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态（暂停 / 帮助 / 时钟）。
 */
export declare function renderDumpling(ctx: CanvasRenderingContext2D, state: DumplingState, view: DumplingView): void;
