import { type WebState } from './engine.ts';
export declare const HUD_RECT: {
    readonly x: 16;
    readonly y: 10;
    readonly w: 556;
    readonly h: 34;
};
export declare const HELP_RECT: {
    readonly x: 584;
    readonly y: 15;
    readonly w: 60;
    readonly h: 24;
};
export declare const FIELD_RECT: {
    readonly x: 16;
    readonly y: 54;
    readonly w: 608;
    readonly h: 256;
};
export declare const STATUS_RECT: {
    readonly x: 16;
    readonly y: 318;
    readonly w: 608;
    readonly h: 68;
};
export declare const HELP_PANEL: {
    readonly x: 70;
    readonly y: 60;
    readonly w: 500;
    readonly h: 280;
};
/** 锚点 i 的屏幕坐标(点击命中用)。 */
export declare function anchorScreen(s: WebState, i: number): {
    x: number;
    y: number;
};
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over';
export interface WebView {
    paused: boolean;
    helpOpen: boolean;
    clockMs: number;
}
/** 命中测试结果:点中锚点 / 点中两辐条间的环段。 */
export type Hit = {
    kind: 'anchor';
    i: number;
} | {
    kind: 'ring';
    i: number;
    ring: number;
} | null;
/** 点击命中:先测锚点(半径 18),再测环段中点(半径 16)。 */
export declare function hitTest(s: WebState, x: number, y: number): Hit;
export declare function helpButtonHit(x: number, y: number): boolean;
export declare function resolveRenderPhase(state: WebState, view: WebView): RenderPhase;
/**
 * 渲染蛛网结网完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export declare function renderWeb(ctx: CanvasRenderingContext2D, state: WebState, view: WebView): void;
