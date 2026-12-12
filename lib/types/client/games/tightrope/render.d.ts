/**
 * 走钢丝渲染模块：纯 canvas 绘图函数，无自身持久状态。
 * 侧视绘制两岸高台、下垂钢丝、带平衡杆的行人、风旗与移动阵风波纹、
 * 顶部不重叠 HUD、底部进度条，按 playing/over/win/paused/help 显式分支，
 * 帮助面板始终在渲染函数末尾最顶层绘制。
 */
import { type TightropeState } from './engine.ts';
import { type ParticleSystem } from '../theme.ts';
/** 界面矩形定义（逻辑像素）。 */
export interface UiRect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}
/** 顶部左栏：关卡与生命（x: 12..160, y: 10..58）。 */
export declare const HUD_LEFT_RECT: UiRect;
/** 顶部中左栏：倾角平衡仪表（x: 176..328, y: 10..58）。 */
export declare const HUD_BALANCE_RECT: UiRect;
/** 顶部中右栏：阵风风旗与方向（x: 344..484, y: 10..58）。 */
export declare const HUD_WIND_RECT: UiRect;
/** 顶部右栏：得分与剩余时间（x: 500..640, y: 10..58）。 */
export declare const HUD_SCORE_RECT: UiRect;
/** 右上角帮助开关按钮，固定 60×24（x: 648..708, y: 10..34）。 */
export declare const HELP_BTN_RECT: UiRect;
/** 步态徽章，位于帮助按钮正下方（x: 648..708, y: 38..58）。 */
export declare const CAREFUL_RECT: UiRect;
/** 空中阵风预警/吹风横幅（x: 270..450, y: 72..108）。 */
export declare const WIND_FLAG_RECT: UiRect;
/** 底部过绳进度条容器（x: 120..600, y: 368..390）。 */
export declare const PROGRESS_RECT: UiRect;
/** 帮助面板矩形（模态，最后绘制，x: 140..580, y: 74..330）。 */
export declare const HELP_PANEL_RECT: UiRect;
/**
 * 判断逻辑坐标点是否命中 60×24 帮助按钮。
 * @param px - 逻辑横坐标。
 * @param py - 逻辑纵坐标。
 * @returns 命中返回 true。
 */
export declare function hitHelpButton(px: number, py: number): boolean;
/**
 * 渲染走钢丝一帧：按 playing / over / win / paused / help 显式分支，
 * 帮助面板固定在函数最末尾绘制，保证始终处于最顶层。
 * @param ctx - 2d 绘图上下文。
 * @param state - 对局状态。
 * @param t - 累计动画时间（毫秒）。
 * @param particles - 可选粒子池，用于在场景后绘制爆发效果。
 * @param dtMs - 本帧经过毫秒数（用于粒子更新）。
 */
export declare function renderTightrope(ctx: CanvasRenderingContext2D, state: TightropeState, t: number, particles?: ParticleSystem, dtMs?: number): void;
