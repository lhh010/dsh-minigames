/**
 * 龙舟竞渡游戏入口:把纯划桨逻辑与 Canvas 渲染接入 {@link MiniGameInstance}。
 * F/J 交替划桨、P 暂停、R 重开、H 或右上「说明」按钮开合帮助面板;
 * 挂载即渲染首帧,帧回调外层 try-catch 兜底防 rAF 中断。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const dragonboatGame: MiniGameDefinition;
