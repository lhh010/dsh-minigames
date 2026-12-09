/**
 * 拉坯陶艺游戏定义：把纯逻辑与渲染接成 MiniGameInstance——转轮上
 * 按住鼠标外推当前带、松手收缩、↑/↓ 或滚轮换工作带、K 或「进窑」
 * 按钮烧制记分；R 重开、P 暂停、H 或右下角按钮开合帮助面板（任何
 * 阶段可看）。每帧回调整体 try-catch，挂载后立即渲染一帧，避免黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const potteryGame: MiniGameDefinition;
