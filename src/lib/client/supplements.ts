import type { Intake, StackItem } from './types'

export interface RepeatIntakePayload {
  supplementId: string
  servings: number
  date: string
  takenAt: string
  scheduledTime: string | null
  countsTowardTotals: boolean
}

/**
 * Build the POST /api/v1/intakes payload to repeat a logged history intake on `date`.
 * Returns null if the underlying supplement was deleted (`supplementId` is null).
 * Captures `takenAt` at activation time so offline-queued requests preserve the original time,
 * and links to the next open scheduled dose for `date` if the supplement is in the user's stack.
 */
export function repeatIntakePayload(
  intake: Pick<Intake, 'supplementId' | 'servings' | 'countsTowardTotals'>,
  date: string,
  stack: Pick<StackItem, 'supplementId' | 'today'>[] = [],
  takenAt: string = new Date().toISOString(),
): RepeatIntakePayload | null {
  if (!intake.supplementId) return null
  const stackItem = stack.find((i) => i.supplementId === intake.supplementId)
  const scheduledTime = stackItem?.today.doses.find((d) => !d.taken)?.time ?? null
  return {
    supplementId: intake.supplementId,
    servings: intake.servings,
    date,
    takenAt,
    scheduledTime,
    countsTowardTotals: intake.countsTowardTotals,
  }
}
