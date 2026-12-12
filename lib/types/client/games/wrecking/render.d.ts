/**
 * 拆楼摆球渲染层：纯 canvas 绘制，无 DOM、无内部状态。侧视工地场景包含
 * 吊车塔身与吊臂、拉球弧线与蓄力预览、编号耐久方块（受裂显示裂纹）、
 * 飞溅碎块、右侧受保护邻居住房、顶部定宽右锚 HUD、底部三格状态条，以及
 * 显式分态遮罩（playing / paused / over / win）。右上 60x24 说明按钮在遮
 * 罩之后绘制，帮助面板永远在渲染函数最末尾（最上层），任何阶段可开合。
 */
import { type ParticleSystem } from '../theme.ts';
import { type WreckingState } from './engine.ts';
/** 说明按钮矩形（60x24，右上角；index 层命中测试共用）。 */
export declare const HELP_RECT: {
    readonly x: 570;
    readonly y: 9;
    readonly w: 60;
    readonly h: 24;
};
/** 交互态瞄准预览（由 index 层传入，无拖拽时 pulling 为 false）。 */
export interface AimPreview {
    /** 是否正在拉球蓄力。 */
    pulling: boolean;
    /** 当前预瞄角度（度）。 */
    aimDeg: number;
    /** 当前蓄力比例 0..1。 */
    power: number;
}
/**
 * 渲染拆楼摆球一帧。
 * 按状态显式分支：playing / paused / over / win / help（帮助面板始终画在最末尾）。
 * @param ctx - 2D 渲染上下文。
 * @param state - 游戏纯数据状态。
 * @param aim - 当前瞄准蓄力预览。
 * @param t - 动画时钟毫秒（用于闪烁提示）。
 * @param particles - 可选粒子池（在遮罩与帮助面板之前绘制）。
 * @param dtMs - 粒子推进毫秒数。
 */
export declare function renderWrecking(ctx: CanvasRenderingContext2D, state: WreckingState, aim: AimPreview, t: number, particles?: ParticleSystem, dtMs?: number): void;
