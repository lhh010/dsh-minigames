import { describe, expect, it } from 'vitest'
import { registerGame, getGames, getGame, registerBuiltinGames } from '../src/client/games/index.ts'
import type { MiniGameDefinition } from '../src/client/games/types.ts'

const dummy: MiniGameDefinition = {
  id: 'dummy',
  title: '测试游戏',
  icon: '🧪',
  description: '单元测试用',
  controls: ['任意键：无操作'],
  create: () => ({
    start: () => {},
    pause: () => {},
    resume: () => {},
    destroy: () => {},
  }),
}

describe('game registry', () => {
  it('registers and lists definitions in order', () => {
    registerGame(dummy)
    const games = getGames()
    expect(games.some(game => game.id === 'dummy')).toBe(true)
  })

  it('returns undefined for an unknown id', () => {
    expect(getGame('nope')).toBeUndefined()
  })

  it('rejects duplicate ids loudly', () => {
    expect(() => registerGame({ ...dummy, id: 'dummy' })).toThrow(/already registered/)
  })

  it('registers the two-hundred-fifty-four built-in games', () => {
    registerBuiltinGames()
    const ids = getGames().map(game => game.id)
    for (const id of ['dino', 'tanks', 'tetris', 'match3', 'snake', '2048', 'minesweeper', 'memory', 'gomoku', 'hop', 'breakout', 'whack', 'othello', 'flappy', 'sudoku', 'pacman', 'aimtrack', 'simon', 'sokoban', 'asteroids', 'pipes', 'colorlines', 'dodger', 'typing', 'lightsout', 'pong', 'stack', 'wordle', 'nonogram', 'peg', 'hanoi', 'fifteen', 'mastermind', 'maze', 'schulte', 'hashi', 'minigo', 'connect4', 'slitherlink', 'racing', 'bubble', 'bomber', 'piano', 'zuma', 'pool', 'td', 'chess', 'pinball', 'flow', 'bowling', 'tents', 'shikaku', 'frogger', 'nurikabe', 'skyscrapers', 'kakuro', 'dominosa', 'hitori', 'fruitslash', 'fillomino', 'heyawake', 'lander', 'fishing', 'bubblewrap', 'papertoss', 'solitaire', 'invaders', 'knifering', 'hoopshot', 'movinghoop', 'rushhour', 'ski', 'suika', 'taiji', 'jumper', 'eggcatcher', 'xiangqi', 'slither', 'danmaku', 'suguru', 'avalanche', 'puyo', 'mahjong', 'minigolf', 'jungle', 'masyu', 'blackjack', 'floodit', 'coinpusher', 'slingshot', 'hole', 'steadyhand', 'grapple', 'qwop', 'copter', 'gravflip', 'reaction', 'circlemath', 'lightspeed', 'stroop', 'yahtzee', 'juggle', 'spotdiff', 'game24', 'tangram', 'sailing', 'traffic', 'rhythm', 'elevator', 'iceslide', 'link', 'balloon', 'sorter', 'rivercross', 'shutbox', 'balance', 'tide', 'burger', 'missile', 'bridge', 'jugs', 'knightour', 'nimgame', 'queens8', 'kenken', 'futoshiki', 'ricochet', 'tiltmaze', 'morse', 'darts', 'onestroke', 'magnet', 'bridgebuilder', 'jenga', 'portal', 'curling', 'ringtoss', 'akari', 'rainwater', 'gears', 'dig', 'lockpick', 'colormix', 'farm', 'dicemaze', 'idiomchain', 'defuse', 'jigsaw', 'lightpath', 'plates', 'rps', 'petpal', 'bonsai', 'fishpond', 'logigrid', 'starbattle', 'alchemy', 'watersort', 'molecule', 'orbit', 'dominorun', 'cakecut', 'liardice', 'caravan', 'rubik', 'battleship', 'darkmaze', 'deepdive', 'backgammon', 'crazy8', 'claw', 'nback', 'robocode', 'tron', 'artillery', 'plinko', 'qix', 'firefighter', 'sheepdog', 'flags', 'goldmine', 'photohunt', 'conductor', 'wordchain', 'crane', 'recipe', 'tangram2', 'wordgrid', 'harvest', 'sudokuX', 'chessend', 'icehockey', 'nonospin', 'marblerun', 'yinyang', 'musicbox', 'circuitbulb', 'mancala', 'scales', 'cryptar', 'setgame', 'treasure', 'fourcolor', 'anttrail', 'quoridor', 'jungle', 'checkershop', 'towercard', 'factory', 'chainrxn', 'vacuum', 'stealth', 'balloonbank', 'cutrope', 'patterniq', 'idlecraft', 'dungeon', 'galcon', 'matchstick', 'detective', 'davinci', 'vennpuzzle', 'symmetry', 'magnets', 'frogswap', 'dicegrid', 'binpack', 'takesix', 'trailmemory', 'draughts', 'planarity', 'banqi', 'dicedungeon', 'pixelpainter', 'timeline', 'ludo', 'screwsort', 'bloom', 'typefall', 'rotation', 'lamplight', 'towerbuild', 'cipherwheel', 'gardenpath', 'dolphindive', 'dominoshuffle', 'cloudseeds', 'origamifold', 'celllife', 'sonardeduct', 'orbitdock', 'fireworks', 'penaltykick', 'bunnybreed', 'loomweave']) {
      expect(ids).toContain(id)
    }
    expect(ids.filter(id => id !== 'dummy')).toHaveLength(266)
    expect(ids).not.toContain('huarong')
  })

  it('getGame returns the registered definition', () => {
    expect(getGame('dino')?.title).toBe('恐龙跳一跳')
    expect(getGame('tanks')?.title).toBe('坦克大战')
    expect(getGame('tetris')?.title).toBe('俄罗斯方块')
    expect(getGame('match3')?.title).toBe('消消乐')
    expect(getGame('fifteen')?.title).toBe('数字华容道 15-Puzzle')
    expect(getGame('snake')?.title).toBe('贪吃蛇')
    expect(getGame('2048')?.title).toBe('2048')
    expect(getGame('minesweeper')?.title).toBe('扫雷')
    expect(getGame('memory')?.title).toBe('记忆翻牌')
    expect(getGame('gomoku')?.title).toBe('五子棋')
    expect(getGame('hop')?.title).toBe('跳一跳')
    expect(getGame('breakout')?.title).toBe('打砖块')
    expect(getGame('whack')?.title).toBe('打地鼠')
    expect(getGame('othello')?.title).toBe('黑白棋')
    expect(getGame('flappy')?.title).toBe('Flappy')
    expect(getGame('sudoku')?.title).toBe('数独')
    expect(getGame('pacman')?.title).toBe('吃豆人')
    expect(getGame('aimtrack')?.title).toBe('跟枪练习')
  })
})
