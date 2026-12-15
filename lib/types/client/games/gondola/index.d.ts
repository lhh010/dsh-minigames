/**
 * 登山缆车（gondola）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。A / ← 或点击山脚站从山脚发车，D / → 或点击山顶站从
 * 山顶发车；P 暂停、R 重开、H 或右上角 60x24「说明」按钮随时开关帮助
 * 面板（面板打开或暂停时不推进模拟）。挂载后立即渲染一帧，帧回调整体由
 * try-catch 包裹，避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 登山缆车小游戏注册定义。 */
export declare const gondolaGame: MiniGameDefinition;
