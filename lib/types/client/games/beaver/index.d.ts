/**
 * 河狸筑坝（beaver）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为 MiniGameInstance。
 * 鼠标移动选择坝段列，点击放木头筑坝抬高塘区水位；漂流木头从上游漂来补充库存。
 * P 暂停、R 重开、H 或右上角 60x24「说明」按钮开关帮助面板（面板打开或暂停时不推进模拟）。
 * 挂载后立即渲染一帧，帧回调整体由 try-catch 包裹，避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const beaverGame: MiniGameDefinition;
