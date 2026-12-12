/**
 * 理发师(barbershop)纯 canvas 渲染层:侧面顾客头像、理发围布与旋转灯柱背景、
 * 径向发束与修剪/刮伤反馈、虚线目标发型轮廓、电动推子、防重叠 HUD 卡片、
 * 显式状态分支遮罩(playing/result/paused/over/win)以及置于渲染函数最末尾的
 * 60x24「说明」按钮与帮助面板。所有绘制仅读取入参,不修改逻辑状态。
 */
import { type ParticleSystem } from '../theme.ts';
import { type BarbershopState } from './engine.ts';
/** 界面矩形定义(用于无重叠布局与点击命中)。 */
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
/** 渲染附加界面状态(由 index 层维护)。 */
export interface RenderUi {
    /** 帮助面板是否展开。 */
    helpOpen: boolean;
    /** 游戏是否暂停。 */
    paused: boolean;
    /** 共享粒子池(可选,在场景后、遮罩前绘制)。 */
    particles?: ParticleSystem;
    /** 本帧粒子推进毫秒数。 */
    dtMs?: number;
}
/** 全部 HUD 与交互控件矩形表(同屏矩形严格两两不重叠)。 */
export declare const UI_RECTS: {
    readonly level: {
        readonly x: 12;
        readonly y: 10;
        readonly w: 92;
        readonly h: 28;
    };
    readonly style: {
        readonly x: 112;
        readonly y: 10;
        readonly w: 122;
        readonly h: 28;
    };
    readonly error: {
        readonly x: 242;
        readonly y: 10;
        readonly w: 136;
        readonly h: 28;
    };
    readonly time: {
        readonly x: 386;
        readonly y: 10;
        readonly w: 84;
        readonly h: 28;
    };
    readonly score: {
        readonly x: 478;
        readonly y: 10;
        readonly w: 82;
        readonly h: 28;
    };
    readonly help: {
        readonly x: 568;
        readonly y: 12;
        readonly w: 60;
        readonly h: 24;
    };
    readonly meter: {
        readonly x: 12;
        readonly y: 382;
        readonly w: 280;
        readonly h: 28;
    };
    readonly skin: {
        readonly x: 300;
        readonly y: 382;
        readonly w: 126;
        readonly h: 28;
    };
    readonly dots: {
        readonly x: 434;
        readonly y: 382;
        readonly w: 100;
        readonly h: 28;
    };
    readonly done: {
        readonly x: 542;
        readonly y: 382;
        readonly w: 86;
        readonly h: 28;
    };
    readonly resultBanner: {
        readonly x: 180;
        readonly y: 158;
        readonly w: 280;
        readonly h: 92;
    };
    readonly helpPanel: {
        readonly x: 100;
        readonly y: 58;
        readonly w: 440;
        readonly h: 304;
    };
};
/** 右上角 60x24「说明」按钮矩形。 */
export declare const HELP_RECT: UiRect;
/** 右下角「交卷完成」按钮矩形。 */
export declare const DONE_RECT: UiRect;
/**
 * 判断逻辑坐标点是否命中指定矩形。
 * @param rect 目标矩形。
 * @param x 逻辑横坐标。
 * @param y 逻辑纵坐标。
 * @returns 命中返回 true。
 */
export declare function hitRect(rect: UiRect, x: number, y: number): boolean;
/**
 * 理发师主渲染入口:场景 → 粒子 → HUD → 显式状态遮罩 → 帮助按钮 → 帮助面板。
 * @param ctx 2D 上下文。
 * @param state 游戏状态(只读)。
 * @param t 时间戳 ms(灯柱与推子动画)。
 * @param ui 帮助/暂停/粒子附加参数。
 */
export declare function renderBarbershop(ctx: CanvasRenderingContext2D, state: BarbershopState, t: number, ui?: RenderUi): void;
