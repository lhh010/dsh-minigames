import { type Bar, type LockState } from './engine.ts';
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
    readonly y: 340;
    readonly w: 608;
    readonly h: 50;
};
export declare const HELP_PANEL: {
    readonly x: 70;
    readonly y: 60;
    readonly w: 500;
    readonly h: 280;
};
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over';
export interface LockView {
    paused: boolean;
    helpOpen: boolean;
    clockMs: number;
    /** 悬停的木条(-1 无)。 */
    hover: number;
}
/** 木条矩形(未推出时)。 */
export declare function barRect(b: Bar): {
    x: number;
    y: number;
    w: number;
    h: number;
};
/** 点击命中:返回木条编号,没有返回 -1。 */
export declare function barAt(s: LockState, x: number, y: number): number;
export declare function helpButtonHit(x: number, y: number): boolean;
export declare function resolveRenderPhase(state: LockState, view: LockView): RenderPhase;
/**
 * 渲染鲁班锁完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export declare function renderLock(ctx: CanvasRenderingContext2D, state: LockState, view: LockView): void;
