/**
 * 打铁锻造 game definition:把纯引擎与渲染接成 MiniGameInstance——鼠标
 * 横移选工位、点击锤击/淬火、P 暂停、R/点击重开、右上角「说明」开合
 * 帮助面板(帮助展开时暂停推演)。挂载即渲染一帧,帧回调内 try-catch,
 * fitCanvas 返回 null 直接抛错(黑屏防线)。粒子火花用共享 createParticles。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const blacksmithGame: MiniGameDefinition;
