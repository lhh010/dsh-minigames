/**
 * 游戏分类：六类 + 全部。面板选择器的标签栏按此过滤 107 张卡。
 * 每个游戏恰好属于一类；tests/categories.spec.ts 锁定全覆盖。
 */

/** 一个分类的展示信息。 */
export interface Category {
  readonly id: string
  readonly label: string
  readonly icon: string
}

/** 分类目录（展示顺序）。 */
export const CATEGORIES: readonly Category[] = [
  { id: 'puzzle', label: '解谜', icon: '🧩' },
  { id: 'board', label: '棋牌', icon: '♟️' },
  { id: 'arcade', label: '街机', icon: '🕹️' },
  { id: 'reflex', label: '反应', icon: '⚡' },
  { id: 'physics', label: '物理·运动', icon: '🎯' },
  { id: 'casual', label: '休闲', icon: '🎲' },
]

/** 游戏 id → 分类 id；未登记的游戏回落到休闲（测试会抓到遗漏）。 */
const CATEGORY_OF: Readonly<Record<string, string>> = {
  // 解谜
  lubanlock: 'puzzle',
  ninerings: 'puzzle',
  spiderweb: 'puzzle',
  chameleon: 'puzzle',
  squirrel: 'puzzle',
  beaver: 'puzzle',
  firefly: 'puzzle',
  nightwatch: 'puzzle',
  gondola: 'puzzle',
  fossil: 'puzzle', sawmill: 'puzzle',
  weatherfront: 'puzzle',
  change: 'puzzle',
  hexmatch: 'puzzle',
  trainyard: 'puzzle',
  minesweeper: 'puzzle', sudoku: 'puzzle', nonogram: 'puzzle', lightsout: 'puzzle',
  hitori: 'puzzle', nurikabe: 'puzzle', heyawake: 'puzzle', fillomino: 'puzzle',
  suguru: 'puzzle', taiji: 'puzzle', masyu: 'puzzle', hashi: 'puzzle',
  slitherlink: 'puzzle', kakuro: 'puzzle', skyscrapers: 'puzzle', shikaku: 'puzzle',
  tents: 'puzzle', dominosa: 'puzzle', floodit: 'puzzle', sokoban: 'puzzle',
  rushhour: 'puzzle', maze: 'puzzle', hanoi: 'puzzle', fifteen: 'puzzle',
  peg: 'puzzle', pipes: 'puzzle', flow: 'puzzle', wordle: 'puzzle',
  mastermind: 'puzzle', circlemath: 'puzzle', game24: 'puzzle', tangram: 'puzzle',
  spotdiff: 'puzzle', memory: 'puzzle', match3: 'puzzle', iceslide: 'puzzle', link: 'puzzle', rivercross: 'puzzle', balance: 'puzzle',
  bridge: 'puzzle', jugs: 'puzzle', knightour: 'puzzle', nimgame: 'puzzle',
  queens8: 'puzzle', kenken: 'puzzle', futoshiki: 'puzzle', ricochet: 'puzzle', onestroke: 'puzzle', jenga: 'puzzle', portal: 'puzzle', akari: 'puzzle', rainwater: 'puzzle', cakecut: 'puzzle', rubik: 'puzzle', robocode: 'puzzle', photohunt: 'puzzle', wordchain: 'puzzle', tangram2: 'puzzle', wordgrid: 'puzzle', gears: 'puzzle', colormix: 'puzzle', dicemaze: 'puzzle', idiomchain: 'puzzle', defuse: 'puzzle', jigsaw: 'puzzle', lightpath: 'puzzle', logigrid: 'puzzle', starbattle: 'puzzle', sudokuX: 'puzzle', nonospin: 'puzzle', yinyang: 'puzzle', circuitbulb: 'puzzle',
  alchemy: 'puzzle', watersort: 'puzzle', molecule: 'puzzle', orbit: 'puzzle',
  // 棋牌
  chess: 'board', xiangqi: 'board', gomoku: 'board', othello: 'board', chessend: 'board', mancala: 'board', quoridor: 'board', jungle: 'board', checkershop: 'board', detective: 'board', davinci: 'board', takesix: 'board', draughts: 'board', banqi: 'board', ludo: 'board',
  connect4: 'board', minigo: 'board', blackjack: 'board', yahtzee: 'board',
  solitaire: 'board', mahjong: 'board', shutbox: 'board',
  // 街机
  volcano: 'arcade',
  lighthouse: 'arcade',
  atc: 'arcade',
  dino: 'arcade', tetris: 'arcade', snake: 'arcade', pacman: 'arcade',
  breakout: 'arcade', invaders: 'arcade', asteroids: 'arcade', danmaku: 'arcade',
  frogger: 'arcade', bomber: 'arcade', bubble: 'arcade', zuma: 'arcade',
  colorlines: 'arcade', puyo: 'arcade', hop: 'arcade', flappy: 'arcade',
  dodger: 'arcade', stack: 'arcade', jumper: 'arcade', avalanche: 'arcade',
  suika: 'arcade', tanks: 'arcade', td: 'arcade', slither: 'arcade',
  fruitslash: 'arcade', gravflip: 'arcade', copter: 'arcade',
  whack: 'arcade', piano: 'arcade', rhythm: 'arcade', elevator: 'arcade', sorter: 'arcade', ringtoss: 'arcade', dig: 'arcade', claw: 'arcade', plinko: 'arcade', firefighter: 'arcade', screwsort: 'arcade', fireworks: 'arcade', burger: 'arcade', missile: 'arcade',
  // 反应
  sandbag: 'reflex',
  eaglehen: 'reflex',
  papercut: 'reflex',
  sugarart: 'reflex',
  bubblewand: 'reflex',
  stoneskip: 'reflex',
  liondance: 'reflex',
  ramenpull: 'reflex',
  dumpling: 'reflex',
  touhu: 'reflex',
  goldfish: 'reflex',
  dragonboat: 'reflex',
  barbershop: 'reflex', carousel: 'reflex',
  jumprope: 'reflex',
  blacksmith: 'reflex',
  aimtrack: 'reflex', simon: 'reflex', schulte: 'reflex', stroop: 'reflex', morse: 'reflex', lockpick: 'reflex', plates: 'reflex', rps: 'reflex', nback: 'reflex', musicbox: 'reflex', setgame: 'reflex', trailmemory: 'reflex', typefall: 'reflex',
  reaction: 'reflex', typing: 'reflex', juggle: 'reflex', steadyhand: 'reflex',
  qwop: 'reflex',
  // 物理·运动
  pickstick: 'physics',
  salmonrun: 'physics',
  hooprolling: 'physics',
  spinningtop: 'physics',
  pogs: 'physics',
  bungee: 'physics',
  paperplane: 'physics',
  tightrope: 'physics', shuffleboard: 'physics', balloondrift: 'physics', wrecking: 'physics',
  climb: 'physics', pottery: 'physics',
  sumo: 'physics',
  kite: 'physics',
  slingshot: 'physics', grapple: 'physics', sailing: 'physics', pinball: 'physics',
  pool: 'physics', bowling: 'physics', minigolf: 'physics', lander: 'physics',
  papertoss: 'physics', knifering: 'physics', hoopshot: 'physics', movinghoop: 'physics',
  ski: 'physics', racing: 'physics', hole: 'physics', tiltmaze: 'physics', darts: 'physics', magnet: 'physics', bridgebuilder: 'physics', curling: 'physics',
  // 休闲
  bubblewrap: 'casual', fishing: 'casual', eggcatcher: 'casual', coinpusher: 'casual', farm: 'casual', petpal: 'casual', caravan: 'casual', deepdive: 'casual', flags: 'casual', recipe: 'casual', harvest: 'casual', balloonbank: 'casual', idlecraft: 'casual', pixelpainter: 'casual', bonsai: 'casual', fishpond: 'casual', balloon: 'casual', tide: 'casual',
}

/** 查游戏分类；未登记回落休闲（全覆盖测试把遗漏顶出来）。 */
export function categoryOf(gameId: string): string {
  return CATEGORY_OF[gameId] ?? 'casual'
}

/** 经典标签（叠加而非互斥）：传统经典游戏同时属于其原类型与经典页。
 * 策展清单——街机黄金时代与桌面上百年以上的玩法原型。 */
const CLASSIC: ReadonlySet<string> = new Set([
  'dino', 'tetris', 'snake', 'pacman', 'breakout', 'pong', 'invaders',
  'asteroids', 'minesweeper', 'sudoku', 'game2048', 'solitaire',
  'chess', 'xiangqi', 'gomoku', 'othello', 'fifteen', 'hanoi',
  'memory', 'whack', 'colorlines',
])

/** 游戏是否属于经典策展清单。 */
export function isClassic(gameId: string): boolean {
  return CLASSIC.has(gameId)
}

/** 某分类在给定游戏表中的数量（标签栏显示 n）。 */
export function countByCategory(gameIds: readonly string[], catId: string): number {
  let n = 0
  for (const id of gameIds) if (categoryOf(id) === catId) n += 1
  return n
}
