/**
 * 收银找零 Cashier Change 游戏定义：把纯逻辑与渲染接成
 * {@link MiniGameInstance}（rAF 帧循环 + 点击/键盘输入 + 暂停恢复 +
 * 结束后重开）。所有随机性来自注入的 mulberry32；帮助面板随时可开关。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const changeGame: MiniGameDefinition;
