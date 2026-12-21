/**
 * 鲑鱼洄游(salmonrun)游戏定义:把纯逻辑引擎与 Canvas 渲染层装配为 MiniGameInstance。
 * 按住左键逆流冲刺;靠近瀑布时按空格/上键跃过(空格按住则冲刺);P 暂停、R 重开、
 * H 或右上角 60x24「说明」按钮开关帮助面板。挂载后立即渲染一帧,帧回调整体
 * 由 try-catch 包裹,避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const salmonrunGame: MiniGameDefinition;
