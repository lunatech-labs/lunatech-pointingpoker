import createClient from 'openapi-fetch'
import type { paths } from './generated/openapi'
import type { Choice } from '../room/nextIssue'
import { historySchema, type HistoryAnswer, type Role } from './snapshot'

const client = createClient<paths>()

// The liveness fetch's bound too, so a request hung on a dead network fails rather than waits.
export const REQUEST_TIMEOUT_MS = 10_000

// Bounds the whole call, body included, since fetch itself settles once the headers arrive.
async function timed<T>(call: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await call(controller.signal)
  } finally {
    clearTimeout(timeout)
  }
}

// A join's 404 resolves; every other failure rejects, so a component's catch is where it lands.
export type JoinOutcome = 'joined' | 'not-a-room'

// Carries the status so a caller can single out a 401, the signal connection.refused() acts on.
export class ApiError extends Error {
  constructor(
    what: string,
    readonly status: number
  ) {
    super(`${what} answered ${status}`)
    this.name = 'ApiError'
  }
}

// Only a 401 says the answering instance does not know this session; a 403 or 409 is routine.
export const isSessionRefusal = (reason: unknown) =>
  reason instanceof ApiError && reason.status === 401

const refused = (what: string, response: Response) => new ApiError(what, response.status)

export async function createRoom(): Promise<string> {
  const { data, response } = await timed(signal =>
    client.POST('/create-room', { parseAs: 'text', signal })
  )
  if (data === undefined) throw refused('create-room', response)
  return data
}

export async function join(roomId: string, name: string, role: Role): Promise<JoinOutcome> {
  const { response } = await timed(signal =>
    client.POST('/rooms/{roomId}/join', {
      params: { path: { roomId } },
      body: { name, role },
      signal
    })
  )
  // The page route has already judged the path, so a 404 here is a room refused after load.
  if (response.status === 404) return 'not-a-room'
  if (!response.ok) throw refused('join', response)
  return 'joined'
}

// Not timed: the connection owns the signal, so leaving and its timeout abort the same pull.
export async function history(roomId: string, signal: AbortSignal): Promise<HistoryAnswer> {
  const { data, response } = await client.GET('/rooms/{roomId}/history', {
    params: { path: { roomId } },
    signal
  })
  if (!response.ok) throw refused('history', response)
  return historySchema.parse(data)
}

export type Command = 'show' | 'clear' | 'revote'

export async function command(roomId: string, name: Command): Promise<void> {
  const path = `/rooms/{roomId}/${name}` as const
  const { response } = await timed(signal =>
    client.POST(path, { params: { path: { roomId } }, signal })
  )
  if (!response.ok) throw refused(name, response)
}

export async function switchRole(roomId: string, role: Role): Promise<void> {
  const { response } = await timed(signal =>
    client.POST('/rooms/{roomId}/role', { params: { path: { roomId } }, body: { role }, signal })
  )
  if (!response.ok) throw refused('role', response)
}

export async function vote(roomId: string, estimation: string): Promise<void> {
  const { response } = await timed(signal =>
    client.POST('/rooms/{roomId}/vote', {
      params: { path: { roomId } },
      body: { estimation },
      signal
    })
  )
  if (!response.ok) throw refused('vote', response)
}

export async function editIssue(roomId: string, issue: string): Promise<void> {
  const { response } = await timed(signal =>
    client.POST('/rooms/{roomId}/edit-issue', {
      params: { path: { roomId } },
      body: { issue },
      signal
    })
  )
  if (!response.ok) throw refused('edit-issue', response)
}

export async function nextIssue(
  roomId: string,
  round: number,
  issue: string,
  outcome: Choice
): Promise<void> {
  const { response } = await timed(signal =>
    client.POST('/rooms/{roomId}/next-issue', {
      params: { path: { roomId } },
      body: { round, issue, outcome },
      signal
    })
  )
  if (!response.ok) throw refused('next-issue', response)
}
