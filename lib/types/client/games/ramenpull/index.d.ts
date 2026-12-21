/**
 * 拉面拉制(ramenpull)游戏定义:把纯逻辑引擎与 Canvas 渲染层装配为 MiniGameInstance。
 * 按住左键/空格拉面、绿带内松手完成一拉;K 揉面;回车出餐;P 暂停、R 重开、
 * H 或右上角 60x24「说明」按钮开关帮助面板。挂载后立即渲染一帧,帧回调整体
 * 由 try-catch 包裹,避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const ramenpullGame: MiniGameDefinition;
