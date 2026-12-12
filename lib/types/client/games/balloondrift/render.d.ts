/**
 * 热气球漂航纯渲染函数:只读 state 绘制场景、HUD、状态遮罩与帮助面板,
 * 不持有模块级可变状态。显式按 playing / paused / over / win / help 分支
 * 调度;60x24「说明」按钮与帮助面板在函数最末尾绘制于最顶层。
 */
import type { BalloonState } from './engine.ts';
import { type ParticleSystem } from '../theme.ts';
/** 渲染矩形定义(用于 HUD 布局与点击命中)。 */
export interface UiRect {
    /** 左上角横坐标。 */
    x: number;
    /** 左上角纵坐标。 */
    y: number;
    /** 宽度。 */
    w: number;
    /** 高度。 */
    h: number;
}
/** 额外渲染选项(由 index 层传入)。 */
export interface RenderOpts {
    /** 粒子系统(可选,在场景之后、遮罩之前绘制)。 */
    particles?: ParticleSystem;
    /** 本帧粒子推进毫秒数。 */
    dtMs?: number;
}
/** 顶部 HUD 与辅助控件矩形表(全部两两不重叠)。 */
export declare const HUD_RECTS: {
    readonly level: {
        readonly x: 10;
        readonly y: 10;
        readonly w: 84;
        readonly h: 28;
    };
    readonly score: {
        readonly x: 102;
        readonly y: 10;
        readonly w: 112;
        readonly h: 28;
    };
    readonly fuel: {
        readonly x: 222;
        readonly y: 10;
        readonly w: 192;
        readonly h: 28;
    };
    readonly time: {
        readonly x: 422;
        readonly y: 10;
        readonly w: 86;
        readonly h: 28;
    };
    readonly lives: {
        readonly x: 516;
        readonly y: 10;
        readonly w: 94;
        readonly h: 28;
    };
    readonly alt: {
        readonly x: 618;
        readonly y: 10;
        readonly w: 102;
        readonly h: 28;
    };
    readonly help: {
        readonly x: 728;
        readonly y: 12;
        readonly w: 60;
        readonly h: 24;
    };
    readonly altimeter: {
        readonly x: 766;
        readonly y: 54;
        readonly w: 22;
        readonly h: 384;
    };
    readonly wind: {
        readonly x: 10;
        readonly y: 462;
        readonly w: 156;
        readonly h: 28;
    };
    readonly status: {
        readonly x: 618;
        readonly y: 462;
        readonly w: 170;
        readonly h: 28;
    };
    readonly flash: {
        readonly x: 270;
        readonly y: 56;
        readonly w: 260;
        readonly h: 32;
    };
    readonly helpPanel: {
        readonly x: 180;
        readonly y: 96;
        readonly w: 440;
        readonly h: 278;
    };
};
/**
 * 返回右上角 60x24「说明」按钮的逻辑坐标矩形。
 * @returns 按钮矩形。
 */
export declare function helpBtnRect(): UiRect;
/**
 * 计算当前相机的基准世界高度(逻辑像素)。
 * @param state - 游戏状态。
 * @returns 相机底部对应的世界高度。
 */
export declare function cameraAlt(state: BalloonState): number;
/**
 * 将世界高度映射为屏幕纵坐标(y 向下)。
 * @param alt - 世界离地高度。
 * @param camY - 相机基准高度。
 * @returns 屏幕纵坐标。
 */
export declare function altToScreenY(alt: number, camY: number): number;
/**
 * 渲染热气球漂航一帧:场景 → 粒子 → HUD → 状态分支遮罩 → 帮助按钮 → 帮助面板。
 * @param ctx - 2D 渲染上下文。
 * @param state - 游戏状态。
 * @param opts - 可选粒子与时间步参数。
 */
export declare function renderBalloonDrift(ctx: CanvasRenderingContext2D, state: BalloonState, opts?: RenderOpts): void;
