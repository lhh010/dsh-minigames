/**
 * 沙壶球（shuffleboard）游戏定义：把纯逻辑引擎与画布渲染组装成
 * {@link MiniGameInstance}（rAF 循环、鼠标瞄准蓄力与键盘备选输入、
 * 暂停/恢复、终局重开、帮助面板随时开合）。每帧回调包 try-catch，
 * 挂载后立即渲染一帧，避免黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 沙壶球小游戏注册定义。 */
export declare const shuffleboardGame: MiniGameDefinition;
