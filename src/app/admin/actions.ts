'use server'

import { run } from '@/lib/action'
import {
  createOrganization,
  deleteOrganization,
  deleteUser,
  purgeUnusedUsers,
  setPlatformRole,
  type OrgInput,
} from '@/lib/portal-service'

export async function createOrganizationAction(input: OrgInput) {
  return run((user) => createOrganization(user, input))
}

export async function deleteOrganizationAction(orgId: string) {
  return run(async (user) => {
    await deleteOrganization(user, orgId)
    return {}
  })
}

export async function setPlatformRoleAction(userId: string, role: 'admin' | 'player') {
  return run(async (user) => {
    await setPlatformRole(user, userId, role)
    return {}
  })
}

export async function deleteUserAction(userId: string) {
  return run(async (user) => {
    await deleteUser(user, userId)
    return {}
  })
}

export async function purgeUnusedUsersAction() {
  return run(async (user) => ({ deleted: await purgeUnusedUsers(user) }))
}

export async function acceptOverCapacityTeamAction(teamId: string) {
  return run(async (user) => {
    const { assertAdmin, audit } = await import('@/lib/authz')
    const { acceptOverCapacityTeam } = await import('@/lib/payment-service')
    await assertAdmin(user)
    await acceptOverCapacityTeam(teamId)
    await audit(user, 'payment.accept_over_capacity', teamId)
    return {}
  })
}

export async function resolvePaymentAlertAction(paymentId: string) {
  return run(async (user) => {
    const { assertAdmin, audit } = await import('@/lib/authz')
    const { resolveAlert } = await import('@/lib/payment-service')
    await assertAdmin(user)
    await resolveAlert(paymentId)
    await audit(user, 'payment.resolve_alert', paymentId)
    return {}
  })
}
