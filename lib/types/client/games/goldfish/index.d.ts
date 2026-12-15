/**
 * 捞金鱼(goldfish)游戏定义:把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。鼠标移动纸网,按住左键压网入水、松开提网捞起;
 * P 暂停、R 重开、H 或右上角 60x24「说明」按钮随时开关帮助面板,
 * 游戏结束/通关后点击或按 R 重开。挂载后立即渲染一帧,帧回调整体由
 * try-catch 包裹,避免黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 捞金鱼小游戏注册定义。 */
export declare const goldfishGame: MiniGameDefinition;
