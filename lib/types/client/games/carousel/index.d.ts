/**
 * 旋转木马游戏定义：将纯物理引擎与纯画布渲染组装为 {@link MiniGameInstance} ——
 * 空格或点击画布沿圆周切线释放圆球，支持暂停/恢复、防误触重开、右上 60x24
 * 「说明」按钮及 H 键开合帮助面板。挂载即绘制首帧，帧回调整体 try-catch 防止
 * 单帧异常中断渲染循环造成黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 旋转木马小游戏注册定义（建议分类：reflex）。 */
export declare const carouselGame: MiniGameDefinition;
