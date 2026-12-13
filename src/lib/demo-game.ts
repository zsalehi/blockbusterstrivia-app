// One block of BlockBusters as a pure state machine, used by the How to play demo.
// No React and no timers: the page feeds it events (pick, buzz, answer, timeout) and decides
// when the computer acts. Kept framework-free so a future full mini-game can reuse it.

export type Side = "player" | "computer"

export type DemoQuestion = {
  letter: string
  question: string
  answer: string
  wrong: [string, string]
}

/** What happened during the block, in order. The page turns these into rule explanations. */
export type Step =
  | { kind: "buzz"; side: Side }
  | { kind: "right"; side: Side; steal: boolean }
  | { kind: "wrong"; side: Side; steal: boolean; choice?: string }
  | { kind: "timeout"; side: Side; steal: boolean }

export type BlockState =
  | { phase: "pick" }
  | { phase: "buzz"; block: number; question: DemoQuestion; choices: string[]; steps: Step[] }
  | { phase: "answer"; block: number; question: DemoQuestion; choices: string[]; steps: Step[]; side: Side; steal: boolean }
  | { phase: "done"; block: number; question: DemoQuestion; choices: string[]; steps: Step[]; winner: Side | null }

export type BlockEvent =
  | { type: "pick"; block: number; question: DemoQuestion; choices: string[] }
  | { type: "buzz"; side: Side }
  | { type: "answer"; side: Side; choice: string }
  | { type: "timeout" }
  | { type: "reset" }

export const ANSWER_SECONDS = 10

export const initialBlock: BlockState = { phase: "pick" }

const other = (side: Side): Side => (side === "player" ? "computer" : "player")

/** Answer choices in random order. `random` is injectable so tests are repeatable. */
export function shuffleChoices(q: DemoQuestion, random: () => number = Math.random): string[] {
  const choices = [q.answer, ...q.wrong]
  for (let i = choices.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[choices[i], choices[j]] = [choices[j], choices[i]]
  }
  return choices
}

/**
 * The rules of one block:
 * - The first side to buzz answers, with ANSWER_SECONDS to do it.
 * - Right: that side claims the block.
 * - Wrong or out of time: the other side gets one chance to steal.
 * - A missed steal leaves the block neutral (playable again).
 * Events that don't fit the current phase are ignored, so a late click or timer can't break the game.
 */
export function blockReducer(state: BlockState, event: BlockEvent): BlockState {
  if (event.type === "reset") return initialBlock

  switch (state.phase) {
    case "pick":
      if (event.type !== "pick") return state
      return { phase: "buzz", block: event.block, question: event.question, choices: event.choices, steps: [] }

    case "buzz":
      if (event.type !== "buzz") return state
      return { ...state, phase: "answer", side: event.side, steal: false, steps: [...state.steps, { kind: "buzz", side: event.side }] }

    case "answer": {
      if (event.type === "answer") {
        if (event.side !== state.side) return state
        if (event.choice === state.question.answer) {
          return finish(state, [...state.steps, { kind: "right", side: state.side, steal: state.steal }], state.side)
        }
        return miss(state, { kind: "wrong", side: state.side, steal: state.steal, choice: event.choice })
      }
      if (event.type === "timeout") return miss(state, { kind: "timeout", side: state.side, steal: state.steal })
      return state
    }

    case "done":
      return state
  }
}

function miss(state: Extract<BlockState, { phase: "answer" }>, step: Step): BlockState {
  const steps = [...state.steps, step]
  if (state.steal) return finish(state, steps, null)
  return { ...state, steps, side: other(state.side), steal: true }
}

function finish(state: Extract<BlockState, { phase: "answer" }>, steps: Step[], winner: Side | null): BlockState {
  return { phase: "done", block: state.block, question: state.question, choices: state.choices, steps, winner }
}

// ---------- the board ----------

// Hexagons with flat tops, columns stepping right, odd columns dropped half a hex (same lattice as the logo).
export const BOARD_COLS = 5
export const BOARD_ROWS = 4

export type Cell = { col: number; row: number }

/** Block numbers run left to right, top to bottom, starting at 1. */
export const blockNumber = ({ col, row }: Cell) => row * BOARD_COLS + col + 1
export const cellOf = (n: number): Cell => ({ col: (n - 1) % BOARD_COLS, row: Math.floor((n - 1) / BOARD_COLS) })

export function neighbours({ col, row }: Cell): Cell[] {
  const odd = col % 2 === 1
  const deltas = odd
    ? [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, 1], [1, 1]]
    : [[0, -1], [0, 1], [-1, -1], [1, -1], [-1, 0], [1, 0]]
  return deltas
    .map(([dc, dr]) => ({ col: col + dc, row: row + dr }))
    .filter((c) => c.col >= 0 && c.col < BOARD_COLS && c.row >= 0 && c.row < BOARD_ROWS)
}

/**
 * The path of blocks (as block numbers) joining the left edge to the right edge using only `owned`
 * blocks, or null if there isn't one. Breadth-first, so it returns a shortest path.
 */
export function leftToRightPath(owned: Set<number>): number[] | null {
  const start = [...owned].filter((n) => cellOf(n).col === 0)
  const prev = new Map<number, number | null>(start.map((n) => [n, null]))
  const queue = [...start]
  while (queue.length) {
    const n = queue.shift()!
    if (cellOf(n).col === BOARD_COLS - 1) {
      const path = [n]
      for (let p = prev.get(n); p != null; p = prev.get(p)) path.unshift(p)
      return path
    }
    for (const next of neighbours(cellOf(n)).map(blockNumber)) {
      if (owned.has(next) && !prev.has(next)) {
        prev.set(next, n)
        queue.push(next)
      }
    }
  }
  return null
}

/** A short finished game for the replay: red ends up joining left to right. */
export const REPLAY: { block: number; side: Side }[] = [
  { block: 8, side: "player" },
  { block: 3, side: "computer" },
  { block: 7, side: "player" },
  { block: 13, side: "computer" },
  { block: 6, side: "player" },
  { block: 9, side: "computer" },
  { block: 4, side: "player" },
  { block: 18, side: "computer" },
  { block: 10, side: "player" },
]
