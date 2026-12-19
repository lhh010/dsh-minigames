/**
 * 包饺子(dumpling)游戏定义:把纯逻辑引擎与 Canvas 渲染层装配为 MiniGameInstance。
 * 点击案台铺皮、按住左键挤馅松手定馅、点击捏褶轨道在褶点处捏褶;P 暂停、R 重开、
 * H 或右上角 60x24「说明」按钮开关帮助面板(面板打开或暂停时不推进模拟)。
 * 挂载后立即渲染一帧,帧回调整体由 try-catch 包裹,避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const dumplingGame: MiniGameDefinition;
