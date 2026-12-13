/**
 * 蹦极救援渲染层：纯 canvas 绘制，无 DOM、无内部状态。侧视峡谷场景包含
 * 左侧崖壁与高台悬臂、风向流线、起跳前绳长深度预览、弹力绳（松弛弧线
 * 与拉伸变色）、摆动抛体预览虚线、待救人员与穿越光环、水面礁石与安全
 * 浮台、顶部 5 张定宽右锚 HUD 卡、底部 3 格状态栏，以及显式分态遮罩
 * （playing / paused / over / win）。右上 60x24 说明按钮在遮罩之后绘制，
 * 帮助面板（help 态）永远画在渲染函数最末尾（最上层），任何阶段均可开合。
 */
import { type ParticleSystem } from '../theme.ts';
import { type BungeeState } from './engine.ts';
/** 右上角说明按钮矩形（60x24，与 index 层点击命中共用）。 */
export declare const HELP_RECT: {
    readonly x: 568;
    readonly y: 9;
    readonly w: 60;
    readonly h: 24;
};
/**
 * 渲染蹦极救援一帧。
 * 显式按状态分支：playing / paused / over / win / help（帮助面板永远在最末尾绘制）。
 * @param ctx - 2D 画布上下文。
 * @param state - 游戏纯数据状态。
 * @param t - 动画时钟毫秒（用于水面波浪、流线与浮标呼吸）。
 * @param particles - 可选粒子池（在遮罩与帮助面板前绘制）。
 * @param dtMs - 粒子步进毫秒数。
 */
export declare function renderBungee(ctx: CanvasRenderingContext2D, state: BungeeState, t: number, particles?: ParticleSystem, dtMs?: number): void;
