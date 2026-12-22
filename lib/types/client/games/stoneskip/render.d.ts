import { type StoneState } from './engine.ts';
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
export interface StoneView {
    paused: boolean;
    helpOpen: boolean;
    clockMs: number;
    /** 鼠标逻辑坐标(用于瞄准虚线)。 */
    aim: {
        x: number;
        y: number;
    } | null;
    /** 石片轨迹点(渲染层维护)。 */
    trail: {
        x: number;
        y: number;
    }[];
    /** 水花特效。 */
    splashes: {
        x: number;
        t: number;
    }[];
    /** 相机左缘的世界 x。 */
    camX: number;
}
/**
 * 计算相机左缘:飞行中让石片固定在屏幕 35% 处;待掷时平滑回到出手点。
 * @param state - 游戏状态。
 * @param camX - 上一帧相机位置(平滑用)。
 * @returns 本帧相机左缘的世界 x。
 */
export declare function cameraX(state: StoneState, camX: number): number;
export declare function helpButtonHit(x: number, y: number): boolean;
export declare function resolveRenderPhase(state: StoneState, view: StoneView): RenderPhase;
/**
 * 渲染打水漂完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态(瞄准坐标、轨迹、水花)。
 */
export declare function renderSkip(ctx: CanvasRenderingContext2D, state: StoneState, view: StoneView): void;
