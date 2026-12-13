import type { Metadata } from 'next'
import Link from 'next/link'
import { query, queryOne } from '@/lib/db'
import { requireAdminPage } from '@/lib/authz'
import { UNUSED_USER_SQL, USER_BLOCKER_SQL } from '@/lib/portal-service'
import { formatDate } from '@/lib/tz'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DeleteUserButton, PurgeUnusedButton, RoleButton } from '../admin-controls'

export const metadata: Metadata = { title: 'Users' }
export const dynamic = 'force-dynamic'

export default async function AdminUsers({ searchParams }: { searchParams: Promise<{ q?: string; show?: string }> }) {
  const { q = '', show } = await searchParams
  const unusedOnly = show === 'unused'
  const viewer = await requireAdminPage('/admin/users')
  const term = q.trim().slice(0, 100)
  const users = await query<{
    id: string
    email: string
    name: string
    role: string | null
    created_at: Date
    orgs: string | null
    blocker: string | null
    unused: boolean
  }>(
    `select u.id, u.email, u.name, p.role, u."createdAt" as created_at,
            (select string_agg(o.name || ' (' || m.role || ')', ', ') from organization_members m
               join organizations o on o.id = m.organization_id where m.user_id = u.id) as orgs,
            ${USER_BLOCKER_SQL} as blocker,
            (${UNUSED_USER_SQL}) as unused
       from "user" u left join profiles p on p.id = u.id
      where ($1 = '' or u.email ilike '%' || $1 || '%' or u.name ilike '%' || $1 || '%' or p.full_name ilike '%' || $1 || '%')
        and (not $2 or (${UNUSED_USER_SQL}))
      order by (p.role = 'admin') desc, u."createdAt" desc
      limit 100`,
    [term.replace(/[\\%_]/g, '\\$&'), unusedOnly]
  )
  const counts = await queryOne<{ total: number; unused: number }>(
    `select count(*)::int as total, (count(*) filter (where ${UNUSED_USER_SQL} and u.id <> $1))::int as unused
       from "user" u left join profiles p on p.id = u.id`,
    [viewer.user.id]
  )
  const tab = (active: boolean) =>
    cn('rounded-md px-3 py-1.5 text-sm', active ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground')

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Users</h1>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex gap-1" aria-label="Filter users">
          <Link href="/admin/users" className={tab(!unusedOnly)} aria-current={!unusedOnly ? 'page' : undefined}>
            All ({counts?.total ?? 0})
          </Link>
          <Link href="/admin/users?show=unused" className={tab(unusedOnly)} aria-current={unusedOnly ? 'page' : undefined}>
            Unused ({counts?.unused ?? 0})
          </Link>
        </nav>
        <form className="flex max-w-md flex-1 gap-2" role="search">
          {unusedOnly && <input type="hidden" name="show" value="unused" />}
          <Input name="q" defaultValue={term} placeholder="Search name or email" aria-label="Search users" />
          <Button type="submit" variant="outline">Search</Button>
        </form>
      </div>

      {unusedOnly && (
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <p className="text-sm text-muted-foreground">
            Unused accounts aren&rsquo;t on any team or organization, aren&rsquo;t admins, never filled in a profile, and are over 24 hours
            old. These are usually bots. Deleting them loses nothing: a real person can still log in later and get a fresh account.
          </p>
          <PurgeUnusedButton count={counts?.unused ?? 0} />
        </div>
      )}

      <ul className="divide-y rounded-xl border bg-card">
        {users.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <div className="min-w-0">
              <p className="truncate font-medium">
                {u.name}{' '}
                {u.role === 'admin' && <span className="ml-1 rounded bg-primary/15 px-1.5 py-0.5 text-xs text-primary">admin</span>}
                {u.unused && <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">unused</span>}
              </p>
              <p className="truncate text-sm text-muted-foreground">{u.email} · joined {formatDate(u.created_at)}</p>
              {u.orgs && <p className="text-xs text-muted-foreground">{u.orgs}</p>}
            </div>
            {u.id !== viewer.user.id && (
              <div className="flex flex-wrap items-center gap-2">
                <RoleButton userId={u.id} name={u.name} isAdmin={u.role === 'admin'} />
                {u.blocker ? (
                  <span className="text-xs text-muted-foreground" title="Remove this first to delete the account">
                    {u.blocker}
                  </span>
                ) : (
                  <DeleteUserButton userId={u.id} email={u.email} />
                )}
              </div>
            )}
          </li>
        ))}
        {!users.length && <li className="p-4 text-muted-foreground">No users match.</li>}
      </ul>
      <p className="text-xs text-muted-foreground">Showing up to 100 users.</p>
    </div>
  )
}
