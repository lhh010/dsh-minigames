import { type PickState, type Stick } from './engine.ts';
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
export declare const STATUS_RECT: {
    readonly x: 16;
    readonly y: 350;
    readonly w: 608;
    readonly h: 40;
};
export declare const HELP_PANEL: {
    readonly x: 70;
    readonly y: 60;
    readonly w: 500;
    readonly h: 280;
};
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over';
export interface PickView {
    paused: boolean;
    helpOpen: boolean;
    clockMs: number;
    /** 鼠标悬停的逻辑坐标(不在桌面上为 null)。 */
    hover: {
        x: number;
        y: number;
    } | null;
}
/** 命中测试:返回点中的棍(半径 10),没有返回 null。 */
export declare function stickAt(s: PickState, x: number, y: number): Stick | null;
/** 悬停棍的可抽提示:两个方向都能 → 绿;一个方向能 → 金;都不能 → 红。 */
export declare function hintFor(s: PickState, t: Stick | null): 'both' | 'one' | 'none';
export declare function helpButtonHit(x: number, y: number): boolean;
export declare function resolveRenderPhase(state: PickState, view: PickView): RenderPhase;
/**
 * 渲染挑棍完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态(悬停坐标驱动可抽提示)。
 */
export declare function renderPick(ctx: CanvasRenderingContext2D, state: PickState, view: PickView): void;
