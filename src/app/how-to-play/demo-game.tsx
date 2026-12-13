'use client'

import { useEffect, useReducer, useRef, useState } from 'react'
import { hexCenter, hexPoints } from '@/components/hex-grid'
import { Button } from '@/components/ui/button'
import {
  ANSWER_SECONDS,
  BOARD_COLS,
  BOARD_ROWS,
  REPLAY,
  blockNumber,
  blockReducer,
  initialBlock,
  leftToRightPath,
  shuffleChoices,
  type Side,
  type Step,
} from '@/lib/demo-game'
import { DEMO_QUESTIONS } from '@/lib/demo-questions'
import { cn } from '@/lib/utils'

const RADIUS = 40
const SEAM = 2.5
const CELLS = Array.from({ length: BOARD_COLS * BOARD_ROWS }, (_, i) => {
  const col = i % BOARD_COLS
  const row = Math.floor(i / BOARD_COLS)
  return { n: blockNumber({ col, row }), ...hexCenter(col, row, RADIUS) }
})
const H = Math.sqrt(3) * RADIUS
const VIEW = { x: -RADIUS, y: -H / 2, w: (BOARD_COLS - 1) * 1.5 * RADIUS + 2 * RADIUS, h: BOARD_ROWS * H + H / 2 }

type Owner = Side | 'neutral'
const FILL: Record<Owner | 'active', string> = {
  player: 'var(--brand-red)',
  computer: 'var(--brand-blue)',
  neutral: 'var(--board-cell)',
  active: 'var(--brand-yellow)',
}

// How the computer behaves: buzzes after a few seconds if you haven't, and isn't always right,
// so you sometimes get the chance to steal.
const COMPUTER_BUZZ_MS = [3200, 4800] as const
const COMPUTER_THINK_MS = [1400, 2400] as const
const COMPUTER_RIGHT = { first: 0.5, steal: 0.8 }
const REPLAY_STEP_MS = 650

const between = ([a, b]: readonly [number, number]) => a + Math.random() * (b - a)

// Real boards don't number blocks in order. The first render uses this fixed scramble so the server
// and browser agree; each new round reshuffles. Index = board position - 1, value = number shown.
const FIRST_LABELS = [7, 2, 9, 4, 1, 6, 3, 8, 5]

function shuffledLabels() {
  const labels = Array.from({ length: BOARD_COLS * BOARD_ROWS }, (_, i) => i + 1)
  for (let i = labels.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[labels[i], labels[j]] = [labels[j], labels[i]]
  }
  return labels
}

/** A random demo question, never the same one twice in a row. */
function randomQuestionIndex(last: number) {
  const i = Math.floor(Math.random() * DEMO_QUESTIONS.length)
  return i === last ? (i + 1) % DEMO_QUESTIONS.length : i
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return reduced
}

/** "What S is…" with the letter highlighted. */
function QuestionText({ text, letter }: { text: string; letter: string }) {
  const prefix = `What ${letter} `
  if (!text.startsWith(prefix)) return <>{text}</>
  return (
    <>
      What <span className="text-brand-yellow">{letter}</span> {text.slice(prefix.length)}
    </>
  )
}

function lesson(step: Step, isLast: boolean, winner: Side | null): string {
  const you = (side: Side) => (side === 'player' ? 'You' : 'The computer')
  switch (step.kind) {
    case 'buzz':
      return step.side === 'player'
        ? 'You buzzed first, so you got to answer. In a real game, wait for the host to name the team that buzzed first.'
        : 'The computer buzzed first, so it answered. Only the team the host names may answer.'
    case 'timeout':
      return `${you(step.side)} ran out of time. Teams get ${ANSWER_SECONDS} seconds to answer, and running out counts as a miss.`
    case 'wrong':
      return step.steal
        ? `${you(step.side)} missed the steal too.`
        : `${you(step.side)} answered wrong, so the other side got the chance to steal the block.`
    case 'right':
      if (step.steal) return `${you(step.side)} stole the block with the right answer.`
      return isLast && winner === 'player' ? 'Right answer: the block is yours.' : 'Right answer: the block goes to the computer.'
  }
}

export function DemoGame() {
  const [state, dispatch] = useReducer(blockReducer, initialBlock)
  // Only the replay fills more than one block; during play the one decided block is derived from `state`.
  const [replayOwners, setReplayOwners] = useState<Map<number, Owner>>(new Map())
  const [replay, setReplay] = useState<{ index: number; path: number[] | null } | null>(null)
  const [secondsLeft, setSecondsLeft] = useState(ANSWER_SECONDS)
  const lastQuestion = useRef(-1)
  const [labels, setLabels] = useState(FIRST_LABELS)
  const label = (block: number) => labels[block - 1]
  const reduced = useReducedMotion()
  const statusRef = useRef<HTMLDivElement>(null)

  const stepCount = state.phase === 'pick' ? 0 : state.steps.length

  // Computer buzzes if you haven't.
  useEffect(() => {
    if (state.phase !== 'buzz') return
    const t = setTimeout(() => dispatch({ type: 'buzz', side: 'computer' }), between(COMPUTER_BUZZ_MS))
    return () => clearTimeout(t)
  }, [state.phase])

  // The 10-second answer clock, for whoever is answering. The computer answers before it runs out.
  useEffect(() => {
    if (state.phase !== 'answer') return
    const deadline = performance.now() + ANSWER_SECONDS * 1000
    const update = () => {
      const left = Math.max(0, Math.ceil((deadline - performance.now()) / 1000))
      setSecondsLeft(left)
      if (left === 0) {
        clearInterval(tick)
        dispatch({ type: 'timeout' })
      }
    }
    const first = setTimeout(update, 0)
    const tick = setInterval(update, 200)
    let think: ReturnType<typeof setTimeout> | undefined
    if (state.side === 'computer') {
      const { question, steal } = state
      think = setTimeout(() => {
        const right = Math.random() < (steal ? COMPUTER_RIGHT.steal : COMPUTER_RIGHT.first)
        const choice = right ? question.answer : question.wrong[Math.floor(Math.random() * 2)]
        dispatch({ type: 'answer', side: 'computer', choice })
      }, between(COMPUTER_THINK_MS))
    }
    return () => {
      clearTimeout(first)
      clearInterval(tick)
      clearTimeout(think)
    }
    // Restart the clock on every new answering turn (a steal is a new turn).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase, stepCount])

  // Move focus to the result so keyboard and screen-reader users hear the outcome.
  useEffect(() => {
    if (state.phase === 'done') statusRef.current?.focus()
  }, [state.phase])

  // The replay: fill the board one block at a time, then highlight the winning path.
  useEffect(() => {
    if (!replay || replay.path) return
    const t = setTimeout(() => {
      const move = REPLAY[replay.index]
      const next = new Map(replayOwners).set(move.block, move.side)
      setReplayOwners(next)
      const done = replay.index + 1 >= REPLAY.length
      const red = new Set([...next].filter(([, side]) => side === 'player').map(([block]) => block))
      setReplay({ index: replay.index + 1, path: done ? leftToRightPath(red) : null })
    }, reduced ? 0 : REPLAY_STEP_MS)
    return () => clearTimeout(t)
  }, [replay, replayOwners, reduced])

  function pick(block: number) {
    const i = randomQuestionIndex(lastQuestion.current)
    lastQuestion.current = i
    const question = DEMO_QUESTIONS[i]
    dispatch({ type: 'pick', block, question, choices: shuffleChoices(question) })
  }

  function playAgain() {
    setReplay(null)
    setReplayOwners(new Map())
    setLabels(shuffledLabels())
    dispatch({ type: 'reset' })
  }

  function startReplay() {
    setReplayOwners(new Map())
    setReplay({ index: 0, path: null })
  }

  const owners: Map<number, Owner> = replay
    ? replayOwners
    : state.phase === 'done'
      ? new Map([[state.block, state.winner ?? 'neutral']])
      : new Map()

  const activeBlock = state.phase === 'buzz' || state.phase === 'answer' ? state.block : null
  const canPick = state.phase === 'pick' && !replay
  const path = new Set(replay?.path ?? [])

  return (
    <div className="grid gap-8 rounded-2xl border bg-card p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
      {/* Board */}
      <div className="relative mx-auto w-full max-w-xs sm:max-w-sm">
        <svg viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`} className="h-auto w-full" aria-hidden>
          {CELLS.map((c) => {
            const owner = owners.get(c.n)
            const fill = c.n === activeBlock ? FILL.active : FILL[owner ?? 'neutral']
            return (
              <g key={c.n} transform={`translate(${c.cx} ${c.cy})`}>
                <polygon
                  points={hexPoints(RADIUS, SEAM)}
                  fill={fill}
                  stroke={path.has(c.n) ? '#ffffff' : 'none'}
                  strokeWidth={path.has(c.n) ? 4 : 0}
                  className={cn(!reduced && 'transition-[fill] duration-300')}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={c.n === activeBlock ? '#1a2230' : '#ffffff'}
                  fontSize={RADIUS * 0.62}
                  fontFamily="var(--font-bebas), sans-serif"
                  opacity={owner && owner !== 'neutral' ? 0.85 : 1}
                >
                  {label(c.n)}
                </text>
              </g>
            )
          })}
        </svg>
        {/* Real buttons over each hexagon, so the board works with keyboard and screen readers. */}
        {canPick &&
          CELLS.map((c) => (
            <button
              key={c.n}
              type="button"
              onClick={() => pick(c.n)}
              aria-label={`Block ${label(c.n)}`}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full outline-none hover:bg-white/15 focus-visible:ring-4 focus-visible:ring-brand-yellow"
              style={{
                left: `${((c.cx - VIEW.x) / VIEW.w) * 100}%`,
                top: `${((c.cy - VIEW.y) / VIEW.h) * 100}%`,
                width: `${((1.6 * RADIUS) / VIEW.w) * 100}%`,
                aspectRatio: '1',
              }}
            />
          ))}
        <p className="mt-3 flex justify-center gap-5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm bg-brand-red" /> You</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm bg-brand-blue" /> Computer</span>
        </p>
      </div>

      {/* Panel */}
      <div ref={statusRef} tabIndex={-1} className="min-h-64 outline-none" aria-live="polite">
        {replay ? (
          <div className="space-y-4">
            <p className="eyebrow">How a game is won</p>
            {replay.path ? (
              <>
                <p className="text-lg font-medium">
                  Red joined the left edge to the right edge, so red wins.
                </p>
                <p className="text-muted-foreground">
                  Each team builds toward its own sides of the board, and blocking the other team matters as much as answering. If time
                  runs out first, the team closest to completing its path usually wins.
                </p>
                <Button onClick={playAgain}>Play a block again</Button>
              </>
            ) : (
              <p className="text-muted-foreground">Watch the board fill up…</p>
            )}
          </div>
        ) : state.phase === 'pick' ? (
          <div className="space-y-3">
            <p className="eyebrow">Try a block</p>
            <p className="text-lg font-medium">Pick any numbered block to start.</p>
            <p className="text-muted-foreground">
              You&rsquo;re red, playing against the computer. A question comes up with a letter, and the answer starts with that letter.
              Buzz before the computer does.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <p className="eyebrow">Block {label(state.block)} &middot; Letter {state.question.letter}</p>
            <p className="text-xl leading-snug font-medium text-balance">
              &ldquo;<QuestionText text={state.question.question} letter={state.question.letter} />&rdquo;
            </p>

            {state.phase === 'buzz' && (
              <div className="space-y-2">
                <Button size="lg" className="w-full sm:w-auto" onClick={() => dispatch({ type: 'buzz', side: 'player' })}>
                  Buzz!
                </Button>
                <p className="text-sm text-muted-foreground">The computer will buzz in a few seconds if you don&rsquo;t.</p>
              </div>
            )}

            {state.phase === 'answer' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">
                    {state.side === 'player' ? (state.steal ? 'Your chance to steal!' : 'You buzzed first. Answer:') : state.steal ? 'The computer is trying to steal…' : 'The computer buzzed first…'}
                  </span>
                  <span className={cn('tabular-nums', secondsLeft <= 3 ? 'text-destructive' : 'text-muted-foreground')} aria-label={`${secondsLeft} seconds left`}>
                    {secondsLeft}s
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className="h-full bg-brand-yellow transition-[width] duration-200 ease-linear" style={{ width: `${(secondsLeft / ANSWER_SECONDS) * 100}%` }} />
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {state.choices.map((choice) => (
                    <Button
                      key={choice}
                      variant="outline"
                      disabled={state.side !== 'player'}
                      onClick={() => dispatch({ type: 'answer', side: 'player', choice })}
                    >
                      {choice}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {state.phase === 'done' && (
              <div className="space-y-4">
                <p className={cn('text-lg font-semibold', state.winner === 'player' ? 'text-brand-red' : state.winner === 'computer' ? 'text-brand-blue' : 'text-foreground')}>
                  {state.winner === 'player' ? 'You won the block!' : state.winner === 'computer' ? 'The computer won the block.' : 'Nobody won the block.'}
                </p>
                <p className="text-sm">
                  Answer: <span className="font-semibold">{state.question.answer}</span>
                </p>
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
                  {state.steps.map((step, i) => (
                    <li key={i}>{lesson(step, i === state.steps.length - 1, state.winner)}</li>
                  ))}
                  {state.winner === null && <li>The block stays neutral and can be picked again later.</li>}
                </ul>
                <div className="flex flex-wrap gap-3">
                  <Button onClick={startReplay}>See how a game is won</Button>
                  <Button variant="outline" onClick={playAgain}>Try another block</Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
