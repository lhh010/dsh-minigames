/**
 * 拆楼摆球游戏定义：将纯物理引擎与画布渲染组装为 {@link MiniGameInstance} ——
 * 鼠标按住拖拉或长按空格沿弧线拉起摆锤、松手摆出砸楼；支持暂停恢复、
 * 结束防误触重开、右上 60x24 说明按钮与 H 键开合帮助面板。挂载即渲染
 * 首帧，帧回调整体 try-catch 防止单帧异常中断 rAF 导致黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 拆楼摆球游戏定义（供注册表挂载，分类建议 physics）。 */
export declare const wreckingGame: MiniGameDefinition;
