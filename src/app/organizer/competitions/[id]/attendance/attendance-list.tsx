'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { Check } from 'lucide-react'
import { setAttendanceAction } from '../../../actions'
import { teamCheckedIn } from '@/lib/attendance-rules'
import type { AttendanceTeam } from '@/lib/attendance-service'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TeamLogo } from '@/components/team-logo'

export function AttendanceList({ dayId, teams, focusTeam }: { dayId: string; teams: AttendanceTeam[]; focusTeam: string | null }) {
  // Taps update the screen straight away; a failed save puts the old state back and says so.
  const [present, setPresent] = useState(() => new Set(teams.flatMap((t) => t.players.filter((p) => p.present).map((p) => p.id))))
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()
  const [search, setSearch] = useState('')
  const focusRef = useRef<HTMLLIElement>(null)

  useEffect(() => {
    focusRef.current?.scrollIntoView({ block: 'start' })
    focusRef.current?.focus()
  }, [])

  function mark(ids: string[], value: boolean) {
    const before = present
    setPresent((cur) => {
      const next = new Set(cur)
      for (const id of ids) {
        if (value) next.add(id)
        else next.delete(id)
      }
      return next
    })
    setError(null)
    startTransition(async () => {
      const res = await setAttendanceAction(dayId, ids, value)
      if (!res.ok) {
        setPresent(before)
        setError(res.error)
      }
    })
  }

  // The scanned team goes first; then teams not yet checked in, so the remaining work is on top.
  const ordered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return teams
      .filter((t) => !q || t.name.toLowerCase().includes(q) || t.players.some((p) => p.full_name.toLowerCase().includes(q)))
      .sort((a, b) => Number(b.id === focusTeam) - Number(a.id === focusTeam))
  }, [teams, search, focusTeam])

  const teamsIn = teams.filter((t) => teamCheckedIn(t.players.filter((p) => present.has(p.id)).length, t.players.length)).length
  const playersIn = teams.reduce((n, t) => n + t.players.filter((p) => present.has(p.id)).length, 0)
  const playersTotal = teams.reduce((n, t) => n + t.players.length, 0)

  if (!teams.length) return <p className="rounded-xl border bg-card p-5 text-muted-foreground">No teams are registered yet.</p>

  return (
    <div className="space-y-4">
      <div className="sticky top-16 z-10 space-y-3 rounded-xl border bg-card/95 p-4 backdrop-blur">
        <p role="status" className="text-sm">
          <span className="font-semibold">{teamsIn} of {teams.length}</span> teams checked in · {playersIn} of {playersTotal} players
        </p>
        <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search teams or players" aria-label="Search teams or players" />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>

      <ul className="space-y-3">
        {ordered.map((t) => {
          const count = t.players.filter((p) => present.has(p.id)).length
          const checkedIn = teamCheckedIn(count, t.players.length)
          const focused = t.id === focusTeam
          return (
            <li
              key={t.id}
              ref={focused ? focusRef : undefined}
              tabIndex={focused ? -1 : undefined}
              aria-label={focused ? `${t.name} (scanned)` : undefined}
              className={`scroll-mt-48 rounded-xl border bg-card p-4 outline-none ${focused ? 'ring-2 ring-primary' : ''}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <TeamLogo url={t.logo_url} name={t.name} />
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-lg font-semibold">{t.name}</h2>
                    <p className={`text-sm ${checkedIn ? 'text-emerald-400' : 'text-muted-foreground'}`}>
                      {checkedIn ? 'Checked in' : 'Not checked in'} · {count} of {t.players.length} here
                    </p>
                  </div>
                </div>
                {count < t.players.length ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => mark(t.players.map((p) => p.id), true)}>
                    Everyone’s here<span className="sr-only">: {t.name}</span>
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="ghost" onClick={() => mark(t.players.map((p) => p.id), false)}>
                    Clear<span className="sr-only"> {t.name}</span>
                  </Button>
                )}
              </div>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {t.players.map((p) => {
                  const on = present.has(p.id)
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => mark([p.id], !on)}
                        className={`flex min-h-12 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${on ? 'border-emerald-500/60 bg-emerald-500/15' : 'border-border hover:bg-accent'}`}
                      >
                        <span aria-hidden className={`flex size-6 shrink-0 items-center justify-center rounded-full border ${on ? 'border-emerald-400 bg-emerald-500 text-white' : 'border-muted-foreground/50'}`}>
                          {on && <Check className="size-4" />}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium">{p.full_name}</span>
                        {p.role === 'captain' && <span className="text-xs text-muted-foreground">Captain</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </li>
          )
        })}
      </ul>
      {!ordered.length && <p className="text-sm text-muted-foreground">No teams or players match “{search}”.</p>}
    </div>
  )
}
