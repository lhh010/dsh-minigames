/**
 * 考古发掘（fossil）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。支持按住左键持续清刷、单击轻点安全收尾、S / 右键
 * 扫描悬停格、P 暂停、R 重开、H 或右上角 60x24「说明」按钮随时开关
 * 帮助面板。挂载后立即渲染一帧，帧回调整体由 try-catch 包裹，避免黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 考古发掘小游戏注册定义。 */
export declare const fossilGame: MiniGameDefinition;
