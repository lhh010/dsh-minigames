/**
 * 萤火虫（firefly）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。移动鼠标引领发光诱饵，空格 / 点击在未亮灯笼旁点灯；
 * P 暂停、R 重开、H 或右上角 60x24「说明」按钮随时开关帮助面板（面板打开
 * 或暂停时不推进模拟）。挂载后立即渲染一帧，帧回调整体由 try-catch 包裹，
 * 避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 萤火虫小游戏注册定义。 */
export declare const fireflyGame: MiniGameDefinition;
