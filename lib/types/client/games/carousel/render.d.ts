/**
 * 旋转木马纯画布渲染层：俯视木马转盘、固定半径木马、外圈分值目标环、
 * 骑乘切线指引与飞行拖尾、顶部定宽右锚 HUD、底部三格状态条、显式分态
 * 覆盖层（playing / paused / over / win）及右上 60x24「说明」按钮。
 * 帮助面板（help 态，15-16px，7 行）始终在渲染函数最末尾绘制（最上层）。
 */
import { type ParticleSystem } from '../theme.ts';
import { type CarouselState } from './engine.ts';
/** 矩形区域描述。 */
export interface UiRect {
    /** 左上角 x。 */
    x: number;
    /** 左上角 y。 */
    y: number;
    /** 矩形宽度。 */
    w: number;
    /** 矩形高度。 */
    h: number;
}
/** 右上角 60x24 说明按钮矩形（index 层命中测试共用）。 */
export declare const HELP_RECT: UiRect;
/**
 * 渲染旋转木马完整一帧。
 * 显式按状态分支渲染：playing / paused / over / win / help，
 * 且帮助面板固定在函数最末尾绘制，确保永远处于最上层。
 * @param ctx - 2D 渲染上下文。
 * @param state - 游戏纯数据状态。
 * @param t - 动画时钟毫秒（用于反转预警脉冲）。
 * @param particles - 可选共享粒子系统。
 * @param dtMs - 粒子步进毫秒数。
 */
export declare function renderCarousel(ctx: CanvasRenderingContext2D, state: CarouselState, t?: number, particles?: ParticleSystem, dtMs?: number): void;
