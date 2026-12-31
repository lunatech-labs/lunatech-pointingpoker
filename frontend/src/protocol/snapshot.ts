import { z } from 'zod'
import type { components } from './generated/openapi'

// The server's one table of role tags, so gen:api and the typecheck catch a renamed role.
export type Role = components['schemas']['Role']

type ObjectOf = typeof z.object

// One definition for both strictness rules: zod's is per object, so two copies could drift.
function build(object: ObjectOf) {
  // The five legal states; value only where the reader may see it.
  const estimation = z.discriminatedUnion('type', [
    object({ type: z.literal('NoEstimation') }),
    object({ type: z.literal('ConfirmedHidden') }),
    object({ type: z.literal('UnconfirmedHidden') }),
    object({ type: z.literal('Confirmed'), value: z.string() }),
    object({ type: z.literal('Unconfirmed'), value: z.string() })
  ])
  // A facilitator's seat has no estimation, so it cannot carry one; each tag must be a Role.
  const seat = z.discriminatedUnion('type', [
    object({ type: z.literal('Voter' satisfies Role), estimation }),
    object({ type: z.literal('Facilitator' satisfies Role) })
  ])
  const participant = object({ id: z.string(), name: z.string(), seat })
  // A recorded outcome; Skip records nothing, so no entry can carry one.
  const outcome = z.discriminatedUnion('type', [
    object({ type: z.literal('Estimate'), value: z.string() }),
    object({ type: z.literal('Parked') })
  ])
  const entry = object({ issue: z.string(), outcome })
  const snapshot = object({
    you: z.string(),
    currentIssue: z.string(),
    votesRevealed: z.boolean(),
    round: z.number().int(),
    history: z.array(entry),
    users: z.array(participant)
  })
  // What GET /rooms/{roomId}/history answers, entries oldest first.
  const history = object({ round: z.number().int(), entries: z.array(entry) })
  return { snapshot, history }
}

// Lenient for the page: an unknown field is dropped, since refusing it could only break the room.
export const { snapshot: snapshotSchema, history: historySchema } = build(z.object)
// Typed as z.object: only the unknown-key rule differs, and nothing infers from these.
export const { snapshot: strictSnapshotSchema, history: strictHistorySchema } = build(
  z.strictObject as ObjectOf
)

export type RoomSnapshot = z.infer<typeof snapshotSchema>
export type HistoryAnswer = z.infer<typeof historySchema>
export type Participant = RoomSnapshot['users'][number]
export type Entry = HistoryAnswer['entries'][number]
export type Seat = Participant['seat']
export type Estimation = Extract<Seat, { type: 'Voter' }>['estimation']
