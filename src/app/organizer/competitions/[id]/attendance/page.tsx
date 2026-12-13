import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { queryOne } from '@/lib/db'
import { UUID_RE, requireOrganizerPage, roleIn } from '@/lib/authz'
import { attendanceList, competitionDays, defaultDay } from '@/lib/attendance-service'
import { MIN_PLAYERS_PRESENT } from '@/lib/attendance-rules'
import { formatDate } from '@/lib/tz'
import { AttendanceList } from './attendance-list'

export const metadata: Metadata = { title: 'Attendance' }
export const dynamic = 'force-dynamic'

export default async function AttendancePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ day?: string; team?: string }>
}) {
  const { id } = await params
  const { day: dayParam, team: teamParam } = await searchParams
  const query = new URLSearchParams()
  if (dayParam) query.set('day', dayParam)
  if (teamParam) query.set('team', teamParam)
  const viewer = await requireOrganizerPage(`/organizer/competitions/${id}/attendance${query.size ? `?${query}` : ''}`)
  if (!UUID_RE.test(id)) notFound()
  const comp = await queryOne<{ id: string; title: string; organization_id: string | null }>(
    `select id, title, organization_id from competitions where id = $1`,
    [id]
  )
  if (!comp) notFound()
  if (!viewer.isAdmin && !(comp.organization_id && roleIn(viewer, comp.organization_id))) notFound()

  const days = await competitionDays(id)
  const day = days.find((d) => d.id === dayParam) ?? defaultDay(days)
  const teams = day ? await attendanceList(id, day.id) : []
  const focusTeam = teamParam && UUID_RE.test(teamParam) ? teamParam : null

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <div>
        <p className="eyebrow">
          <Link href={`/organizer/competitions/${id}`} className="hover:underline">{comp.title}</Link>
        </p>
        <h1 className="mt-2 text-3xl font-bold">Attendance</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Tap each player who is here. A team is checked in once at least {MIN_PLAYERS_PRESENT} of its players are.
        </p>
      </div>

      {!day ? (
        <p className="rounded-xl border bg-card p-5 text-muted-foreground">
          This competition has no event days yet. <Link href={`/organizer/competitions/${id}`} className="underline">Add them in the settings</Link> first.
        </p>
      ) : (
        <>
          {days.length > 1 && (
            <nav aria-label="Event days" className="flex flex-wrap gap-2">
              {days.map((d) => (
                <Link
                  key={d.id}
                  href={`/organizer/competitions/${id}/attendance?day=${d.id}${focusTeam ? `&team=${focusTeam}` : ''}`}
                  aria-current={d.id === day.id ? 'page' : undefined}
                  className={`rounded-full border px-3 py-1.5 text-sm ${d.id === day.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent'}`}
                >
                  {d.label} · {formatDate(d.starts_at, 'monthDay')}
                </Link>
              ))}
            </nav>
          )}
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{day.label}</span> · {formatDate(day.starts_at, 'dateTime')}
          </p>
          <AttendanceList key={day.id} dayId={day.id} teams={teams} focusTeam={focusTeam} />
        </>
      )}
    </div>
  )
}
