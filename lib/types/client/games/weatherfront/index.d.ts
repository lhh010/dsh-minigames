/**
 * 气象台游戏定义：将纯锋面预报引擎与画布渲染组装为 {@link MiniGameInstance}，
 * 包含 rAF 帧循环、点击/拖拽填报瓦片、键盘快捷键、60×24 帮助按钮、暂停/恢复
 * 以及终局重开。挂载后立即绘制首帧并捕获每帧回调异常，杜绝黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 气象台小游戏定义（分类建议：puzzle）。 */
export declare const weatherfrontGame: MiniGameDefinition;
