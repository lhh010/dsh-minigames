/**
 * 蹦极救援游戏定义：将纯物理引擎与画布渲染组装为 {@link MiniGameInstance} ——
 * ↑/↓ 在起跳前缩短或放长弹力绳，空格起跳并在摆动中松绳（点击等价于空格）；
 * 支持暂停恢复、结束防误触重开、右上 60x24 说明按钮与 H 键开合帮助面板。
 * 挂载即刻渲染首帧，帧回调整体 try-catch 防止单帧异常中断 rAF 导致黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 蹦极救援游戏定义（供注册表挂载，分类建议 physics）。 */
export declare const bungeeGame: MiniGameDefinition;
