/**
 * 纸飞机纯渲染函数:只读 state 绘制办公室横卷场景、HUD、状态遮罩与帮助面板,
 * 不持有模块级可变状态。按 playing / paused / over / win / help 显式分支
 * 调度;60x24「说明」按钮与帮助面板在函数最末尾绘制于最顶层。
 */
import type { PaperPlaneState } from './engine.ts';
import { type ParticleSystem } from '../theme.ts';
/** 逻辑像素矩形(用于 HUD 布局与按钮点击命中)。 */
export interface UiRect {
    /** 左上角横坐标。 */
    x: number;
    /** 左上角纵坐标。 */
    y: number;
    /** 矩形宽度。 */
    w: number;
    /** 矩形高度。 */
    h: number;
}
/** 可选渲染附带参数(由 index 层传入)。 */
export interface RenderOpts {
    /** 粒子系统(场景之后、遮罩之前绘制)。 */
    particles?: ParticleSystem;
    /** 本帧粒子推进毫秒数。 */
    dtMs?: number;
}
/** 飞机在屏幕上的固定横坐标(留出右侧视野观察前方热气流与障碍)。 */
export declare const PLANE_SCREEN_X = 180;
/** 天花板在屏幕上的纵坐标(FLOOR_Y - CEIL_ALT = 70)。 */
export declare const CEIL_SCREEN_Y: number;
/** 全部 HUD 与辅助面板矩形表(同屏活跃矩形两两严格不重叠)。 */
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
    readonly speed: {
        readonly x: 222;
        readonly y: 10;
        readonly w: 184;
        readonly h: 28;
    };
    readonly dist: {
        readonly x: 414;
        readonly y: 10;
        readonly w: 136;
        readonly h: 28;
    };
    readonly throws: {
        readonly x: 558;
        readonly y: 10;
        readonly w: 162;
        readonly h: 28;
    };
    readonly help: {
        readonly x: 728;
        readonly y: 12;
        readonly w: 60;
        readonly h: 24;
    };
    readonly progress: {
        readonly x: 10;
        readonly y: 462;
        readonly w: 356;
        readonly h: 28;
    };
    readonly clips: {
        readonly x: 376;
        readonly y: 462;
        readonly w: 122;
        readonly h: 28;
    };
    readonly pitch: {
        readonly x: 508;
        readonly y: 462;
        readonly w: 112;
        readonly h: 28;
    };
    readonly status: {
        readonly x: 630;
        readonly y: 462;
        readonly w: 158;
        readonly h: 28;
    };
    readonly flash: {
        readonly x: 260;
        readonly y: 74;
        readonly w: 280;
        readonly h: 30;
    };
    readonly crashBanner: {
        readonly x: 240;
        readonly y: 196;
        readonly w: 320;
        readonly h: 52;
    };
    readonly helpPanel: {
        readonly x: 180;
        readonly y: 112;
        readonly w: 440;
        readonly h: 286;
    };
};
/**
 * 返回右上角 60x24「说明」按钮的逻辑坐标矩形。
 * @returns 按钮矩形。
 */
export declare function helpBtnRect(): UiRect;
/**
 * 计算水平相机左边缘对应的世界横坐标。
 * @param state - 游戏状态。
 * @returns 相机左边缘世界横坐标。
 */
export declare function cameraX(state: PaperPlaneState): number;
/**
 * 将世界横坐标换算为屏幕横坐标。
 * @param wx - 世界横坐标。
 * @param camX - 相机左边缘世界横坐标。
 * @returns 屏幕横坐标。
 */
export declare function worldToScreenX(wx: number, camX: number): number;
/**
 * 将世界离地高度换算为屏幕纵坐标(y 向下)。
 * @param alt - 离地高度。
 * @returns 屏幕纵坐标。
 */
export declare function altToScreenY(alt: number): number;
/**
 * 渲染纸飞机一帧:办公室场景 → 热气流与终点 → 回形针与障碍 → 纸飞机 → 粒子 → HUD → 状态遮罩 → 帮助按钮 → 帮助面板。
 * @param ctx - 2D 渲染上下文。
 * @param state - 游戏状态。
 * @param opts - 可选粒子系统与帧时长参数。
 */
export declare function renderPaperPlane(ctx: CanvasRenderingContext2D, state: PaperPlaneState, opts?: RenderOpts): void;
