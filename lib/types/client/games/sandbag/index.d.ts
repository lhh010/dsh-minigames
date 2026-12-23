/**
 * 丢沙包(sandbag)游戏定义:A/D 跳格躲沙包,J 捡起扔回;P 暂停、R 重开、
 * H 或右上角「说明」开关帮助。挂载后立即渲染一帧,帧回调整体由 try-catch 包裹。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const sandbagGame: MiniGameDefinition;
