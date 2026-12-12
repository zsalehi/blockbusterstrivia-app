'use client'

import { acceptOverCapacityTeamAction, resolvePaymentAlertAction } from '../actions'
import { Status, useAction } from '@/components/action-ui'
import { ConfirmButton } from '@/components/confirm-button'

export function AcceptTeamButton({ teamId, name }: { teamId: string; name: string }) {
  const { pending, error, run } = useAction()
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <ConfirmButton
        size="sm"
        variant="outline"
        destructive={false}
        disabled={pending}
        message={`Let "${name}" in even though the competition was full? Their invites go out and the captain gets a receipt. To refund them instead, remove the team from the organizer roster.`}
        confirmLabel="Accept team"
        onConfirm={() => run(() => acceptOverCapacityTeamAction(teamId))}
      >
        Accept team
      </ConfirmButton>
      <Status error={error} done={null} />
    </span>
  )
}

export function ResolveAlertButton({ paymentId }: { paymentId: string }) {
  const { pending, error, run } = useAction()
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <ConfirmButton
        size="sm"
        variant="ghost"
        destructive={false}
        disabled={pending}
        message="Mark this alert as handled? It only hides the alert. Refund status still updates on its own from Square."
        confirmLabel="Mark handled"
        onConfirm={() => run(() => resolvePaymentAlertAction(paymentId))}
      >
        Mark handled
      </ConfirmButton>
      <Status error={error} done={null} />
    </span>
  )
}
