/**
 * 抽陀螺（spinningtop）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。方向键 / WASD 移动（或鼠标悬停指向），空格 / 点击
 * 抽鞭，P 暂停、R 重开、H 或右上角 60x24「说明」按钮随时开关帮助面板
 * （面板打开或暂停时不推进模拟）。挂载后立即渲染一帧，帧回调整体由
 * try-catch 包裹，避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 抽陀螺小游戏注册定义。 */
export declare const spinningtopGame: MiniGameDefinition;
