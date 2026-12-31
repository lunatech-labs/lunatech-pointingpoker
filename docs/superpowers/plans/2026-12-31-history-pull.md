# History pull Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the round history off the snapshot onto `GET /rooms/<slug>/history`, which the page pulls whenever the snapshot's `round` is ahead of the history it holds.

**Architecture:** The room actor answers a pull with one encoded copy per round, built by a pure encoder and kept in the behaviour's parameters. The page keeps a held history beside the snapshot in its store and pulls it from the connection, which already owns the stream, the 5 s tick and the refused path. The snapshot loses `history` last, once the page no longer reads it.

**Tech Stack:** Scala 3, Pekko typed, tapir 1.14 with circe; TypeScript, React, zod 4, openapi-fetch, vitest; Playwright.

**Spec:** `docs/superpowers/specs/2026-12-31-history-pull-design.md` (approved 2026-12-31).

## Global Constraints

- Wire: `{ "round": <Int>, "entries": [{ "issue", "outcome" }] }`, entries oldest first, each entry encoded exactly as the snapshot's `history` encodes it today (`RoomSnapshot`'s `given Encoder[Room.Entry]`).
- Answers: `200` with `Cache-Control: no-store`; `401` for no cookie, an unknown token, or no such room. No room is created by a pull.
- Page: no new timer. Pulls happen on a snapshot, on a tick of `TICK_MS`, and on a `200`; never once stopped; one at a time; abandoned after `FETCH_TIMEOUT_MS`.
- Code comments: one or two lines each (the user's rule).
- Each new or changed test is proved able to fail: break the mechanism it names, see it go red, revert. After a frontend mutation, rebuild (`npm run build`) before any manual run.
- `git add` new Scala files before `sbt styleCheck` (scalafmt runs in git mode).

## Rulings

Choices the spec left to the plan, each with the simpler alternative it was weighed against.

1. **Body type.** The room holds `EncodedHistory(round: Int, json: String)`. Tapir serves the `String` through `stringBodyUtf8AnyFormat(Codec.string.format(CodecFormat.Json()).schema(Schema[History].as[String]))`, where `History` is a private, documentation-only case class in `Endpoints`. A pull at a held round does no JSON encoding; it pays only the UTF-8 copy of the string. Rejected: holding bytes, which saves that copy but needs a raw body with a JSON format that tapir's helpers do not offer.
2. **Where the copy lives.** In a new `held: Option[EncodedHistory]` parameter of `Room.receiveBehaviour`. Every existing call passes it through unchanged. A pull reuses the copy when its `round` equals `data.state.roundNumber`; otherwise it encodes a new copy and replaces the old. Simpler than clearing the copy in `NextIssue`: the round check alone is correct. A superseded copy lives until the next pull, which every connected page sends within a round trip of the Next issue, so memory still stays at one copy per room.
3. **Reply type.** `Room.HistoryPull = EncodedHistory | Unresolved.type`, reusing `Unresolved` instead of adding a refusal.
4. **Page schema.** `build()` in `protocol/snapshot.ts` returns both schemas, so the entry and outcome definitions are shared between them. `Entry` is inferred from the history schema.
5. **Timeout ownership.** The connection owns the pull's `AbortController` and timeout, as `check()` does, and hands the signal to `deps.pullHistory(roomId, signal)`. `api.history` does not use `timed`. That keeps stop-abort and timeout on one controller, testable with fake timers. Rejected: merging two signals (`AbortSignal.any`).
6. **Where the held history lives.** In `RoomStore` as `history: HistoryAnswer`, starting at `{ round: 0, entries: [] }`. `App` passes `room.history.entries` to `RoomPage`, and `applySnapshot(s, history)` takes it as a required argument. A default argument would let a caller silently keep an empty history.
7. **A pull's 401.** It goes through the same local `refuse()` that the returned `refused()` method calls. There is one path, not a copy.
8. **Incidental case, approved by the user:**
   - The README's "the room keeps it for its own life" has been stale since #611 (newest 100). The drafted text corrects it.

## Review Focus

1. **First pull of a fresh room:** the answer is `round 1`, `entries: []`. The page shows no panel and the dialog shows position 1. Pinned by the encoder case "give an empty history as an empty array" (Task 1) and the connection case "holds an empty first answer" (Task 2).
2. **A `200` whose body fails the schema, or a `404` from an old instance during a rolling deploy:** both are failures retried at the next tick and must never reach `refused()`. A reload loop here would hit every page during a deploy. Pinned in Task 2.
3. **A session that is no longer a member:** it still pulls, since access is the stream's. Pinned in Task 1's room cases.
4. **An answer newer than the latest snapshot:** it is held and triggers no further pull. Pinned by the predicate table in Task 2.
5. **A snapshot carrying an unknown `history` field from an old server:** the lenient schema drops it (the existing "drop an unknown key when lenient" case), and the page shows the held history, not the snapshot's. Pinned by Task 2's view case "takes the history it is given, not the snapshot's", renamed "takes the history it is given" in Task 3, once the snapshot type has no `history` for the page to read.

---

### Task 1: The server serves the history

**Files:**
- Create: `src/main/scala/com/lunatech/pointingpoker/actors/EncodedHistory.scala`
- Create: `src/test/scala/com/lunatech/pointingpoker/actors/EncodedHistorySpec.scala`
- Create: `src/test/scala/com/lunatech/pointingpoker/actors/HistoryContractSpec.scala`
- Create: `frontend/src/protocol/history.contract.test.ts`
- Modify: `src/main/scala/com/lunatech/pointingpoker/actors/Room.scala` (commands, `receiveBehaviour`)
- Modify: `src/main/scala/com/lunatech/pointingpoker/actors/RoomManager.scala` (command, routing beside `ValidateToken`)
- Modify: `src/main/scala/com/lunatech/pointingpoker/Endpoints.scala`, `src/main/scala/com/lunatech/pointingpoker/API.scala`
- Modify: `frontend/src/protocol/snapshot.ts` (add the history schemas; the snapshot keeps `history` until Task 3)
- Regenerate: `frontend/src/protocol/generated/openapi.json`, `openapi.d.ts`
- Test: `RoomSpec.scala`, `RoomManagerSpec.scala`, `APISpec.scala`

**Interfaces:**
- Produces (Scala):
  - `final case class EncodedHistory(round: Int, json: String)`
  - `object EncodedHistory { def of(round: Int, history: Seq[Room.Entry]): EncodedHistory }`: the room calls it with `data.state.history.toList`, since `BoundedVector` is not a `Seq`. Compact JSON (`noSpaces`, as `SSE` prints snapshots), built with `RoomSnapshot`'s Entry encoder.
  - `Room.PullHistory(token: SessionToken, replyTo: ActorRef[HistoryPull]) extends Command`
  - `type Room.HistoryPull = EncodedHistory | Unresolved.type`
  - `RoomManager.PullHistory(roomId: Slug, token: Room.SessionToken, replyTo: ActorRef[Room.HistoryPull]) extends Command`
  - `Endpoints.history`, listed in `Endpoints.all`
- Produces (TS, `protocol/snapshot.ts`): `historySchema`, `strictHistorySchema`, `type HistoryAnswer = z.infer<typeof historySchema>`, and `Entry = HistoryAnswer['entries'][number]`.

- [ ] **Step 1: Write the failing encoder cases** in `EncodedHistorySpec` ("EncodedHistory.of" should …):
  - "carry the round and the entries oldest first, tagged as the snapshot's history": `parse(EncodedHistory.of(3, entries).json)` equals `Json.obj("round" -> 3, "entries" -> entries.asJson)` (with `RoomSnapshot.given`), where `entries` = `Entry("PP-1", Estimate("3"))`, `Entry("PP-2", Parked)`. Also `.round mustBe 3`.
  - "give an empty history as an empty array": `parse(EncodedHistory.of(1, Nil).json)` is `{"round":1,"entries":[]}`.
- [ ] **Step 2: Write the failing room cases** in `RoomSpec`, beside "return Unresolved for an unknown token". Each uses `testKit.createTestProbe[Room.HistoryPull]()`.
  - "answer a pull with the room's round and history": a room `withUsers(user).withRoundNumber(3).withHistory(e1, e2)` answers `EncodedHistory.of(3, List(e1, e2))`.
  - "encode one copy per round": two pulls give answers whose `json` are the same reference (`(a.json eq b.json) mustBe true`).
  - "answer the new round after Next issue": a first pull at round 1 holds a copy. An accepted `Room.NextIssue(token, 1, "PP-2", Some(Outcome.Parked), _)` then makes the next pull answer round 2 with the new entry.
  - "answer the new round with the same entries after a Skip": a first pull at round 1 holds a copy. Then `outcome = None` gives round 2 and the old entries.
  - "answer a session that is no longer a member": after `Room.Depart` and the member's removal, the same token still gets an `EncodedHistory`.
  - "answer a pull with an unknown token as Unresolved".
- [ ] **Step 3: Write the failing manager cases** in `RoomManagerSpec`, mirroring the two `ValidateToken` cases:
  - "pass PullHistory through to an existing room"
  - "answer PullHistory against an unknown room as Unresolved instead of creating it", which asserts that no child is spawned, as its `ValidateToken` twin does. This is the spec's "401 … for a room that does not exist; and after that last pull no room exists" case. `APISpec`'s manager is a stub, so it cannot test it.
- [ ] **Step 4: Write the failing endpoint cases** in `APISpec`. First add a stub branch before `case other`: `PullHistory` with `validToken` replies `EncodedHistory(3, """{"round":3,"entries":[]}""")`, and any other token replies `Unresolved`.
  - "answer a history pull with the room's encoded copy, never cached": `Get(s"/rooms/$roomId/history")` with the valid cookie gives `200`, a JSON content type, `Cache-Control: no-store`, and that exact body.
  - "answer 401 for a history pull with no session cookie"
  - "answer 401 for a history pull with an unresolvable session cookie"
- [ ] **Step 5: Run and see them fail to compile.** Run `sbt "testOnly *EncodedHistorySpec *RoomSpec *RoomManagerSpec *APISpec"`. It is expected to fail with `EncodedHistory`, `PullHistory` and `HistoryPull` not found.
- [ ] **Step 6: Implement**, following Rulings 1–3.
  - Add `EncodedHistory`. In `Room`, add `PullHistory`, `HistoryPull`, the `held` parameter (passed through by every call) and the pull branch.
  - Route `RoomManager.PullHistory` as `ValidateToken` is routed (`None => replyTo ! Room.Unresolved`).
  - Declare `Endpoints.history`: `endpoint.get.in(roomPath / "history").in(sessionIn)`, the string JSON body, `.out(header("Cache-Control", "no-store"))`, `.errorOut(statusCode(StatusCode.Unauthorized))`. The private `History(round: Int, entries: List[Room.Entry])` derives its `Schema` with `Schema[Room.Outcome]` derived under `Configuration.default.withDiscriminator("type")`, as `Choice` does.
  - Write `API`'s server logic. With no token, answer `Left(())`. Otherwise ask `RoomManager.PullHistory`: `EncodedHistory` gives `Right(json)` and `Unresolved` gives `Left(())`, with a logged ask failure as `events` does.
- [ ] **Step 7: Run the cases and see them pass.** Run the same command. Expected: all green.
- [ ] **Step 8: Prove the room cases can fail.**
  - Re-encode on every pull (ignore `held`): "encode one copy per round" goes red.
  - Drop the round check: "answer the new round after Next issue" goes red.
  - Revert both changes.
- [ ] **Step 9: Write the contract.**
  - `HistoryContractSpec` writes `EncodedHistory.of(...).json` to `target/contract-history/<state>.json`, emptying only that directory in `beforeAll`, as `SnapshotContractSpec` does for its own. Its one state is `history` (`Entry("PP-1", Estimate("8"))` and `Entry("", Parked)`), moved from `SnapshotContractSpec`.
  - `history.contract.test.ts` mirrors `snapshot.contract.test.ts` over `../../../target/contract-history/` with `strictHistorySchema`.
  - Add the two schemas to `build()` per Ruling 4: `object({ round: z.number().int(), entries: z.array(object({ issue: z.string(), outcome })) })`.
- [ ] **Step 10: Regenerate the API types.** Run `sbt genOpenApi && npm run gen:api`. Expected: `openapi.json` gains `/rooms/{roomId}/history` with a `200` JSON body of schema `History`. The outcome types may be named `Estimate1` and `Parked1`, because `Choice` already uses `Estimate` and `Parked`. Nothing reads those names.
- [ ] **Step 11: Run the contract and the checks.** Run:
  ```
  sbt "testOnly *HistoryContractSpec *SnapshotContractSpec"
  npm run test:unit -- src/protocol
  npm run typecheck
  npm run lint
  git add -A src frontend/src/protocol
  sbt styleCheck
  ```
  Expected: all green. Then prove the contract can fail: rename `entries` in the encoder, see the strict parse go red, and revert.
- [ ] **Step 12: Commit.** `git add` the new and changed files, then commit with the message `feat: serve a room's round history on its own endpoint`.

### Task 2: The page pulls and shows the held history

**Files:**
- Modify: `frontend/src/protocol/api.ts` (add `history`)
- Modify: `frontend/src/room/connection.ts` (`shouldPull`, the pull, `RoomStore.history`, `ConnectionDeps.pullHistory`, `refuse()`)
- Modify: `frontend/src/room/view.ts` (`applySnapshot(s, history)`)
- Modify: `frontend/src/components/App.tsx`, `RoomPage.tsx` (the `history` prop), `frontend/src/main.tsx` (`pullHistory: api.history`)
- Test: `frontend/src/room/connection.test.ts`, `view.test.ts`, `frontend/src/protocol/api.test.ts`

**Interfaces:**
- Consumes: `historySchema`, `HistoryAnswer`, `Entry` (Task 1); `GET /rooms/{roomId}/history` in `paths`.
- Produces:
  - `api.history(roomId: string, signal: AbortSignal): Promise<HistoryAnswer>`: throws `ApiError('history', status)` on a non-2xx answer, and throws on a body that `historySchema` refuses.
  - `export function shouldPull(latestRound: number, heldRound: number, inFlight: boolean): boolean`
  - `RoomStore = { lost; fatal; snapshot; history: HistoryAnswer }`
  - `ConnectionDeps.pullHistory: (roomId: string, signal: AbortSignal) => Promise<HistoryAnswer>`
  - `applySnapshot(s: RoomSnapshot, history: Entry[]): View`

- [ ] **Step 1: Write the failing predicate table** (`describe('shouldPull')`, `it.each`):
  `[1, 0, false, true]`, `[2, 1, false, true]`, `[1, 1, false, false]`, `[2, 1, true, false]`, `[0, 0, false, false]`, `[1, 2, false, false]`, as `(latest, held, inFlight, expected)`.
- [ ] **Step 2: Write the failing api cases** in `api.test.ts`, following its existing fetch stubbing:
  - a `200` with a valid body resolves to it
  - a `401` rejects so that `isSessionRefusal` is true
  - a `404` rejects so that `isSessionRefusal` is false
  - a `200` with `{ round: 1 }` rejects so that `isSessionRefusal` is false
- [ ] **Step 3: Write the failing connection cases** (`describe('the history pull')`). `connect()` gains a `pullHistory` mock whose default resolves `{ round: 1, entries: [] }`, so existing cases settle after one pull. Fake timers are used as in the existing watchdog cases.
  - "pulls once on a snapshot ahead of the held history, and holds the answer": one call for `/c-1`'s room. `getSnapshot().history` is the answer.
  - "holds an empty first answer": `history.entries` is `[]` and `history.round` is 1.
  - "pulls again at once when an answer is still behind": snapshot round 3, first answer round 2, so a second call happens with no tick.
  - "makes no second pull on a failure before the next tick, which retries": a rejection, then no call until `TICK_MS` passes, then one call.
  - "abandons a pull after FETCH_TIMEOUT_MS, and the next tick pulls": a mock that rejects on its signal's abort; one more call after `FETCH_TIMEOUT_MS + TICK_MS`.
  - "takes a 401 to the refused path": the pull rejects with `new ApiError('history', 401)`, so `lost` is true and `fetchPage` is called.
  - "never takes a 404 or a bad body to the refused path": `ApiError(…, 404)` and a plain `Error` leave `fetchPage` uncalled.
  - "aborts the pull in flight on leave, and starts none after": the signal is aborted. A still-behind `200` that resolves after `leave()` causes no second call.
- [ ] **Step 4: Update `view.test.ts`.** Every `applySnapshot(x)` becomes `applySnapshot(x, [])`. Delete "carries the room's history, oldest first", which the next case replaces. Add the case "takes the history it is given, not the snapshot's": a snapshot with one entry plus `[e1, e2]` gives `view.history` equal to `[e1, e2]`.
- [ ] **Step 5: Run and see them fail.** Run `npm run test:unit -- src/room src/protocol/api.test.ts`. It is expected to fail on the missing `shouldPull`, `history`, `pullHistory` and the second argument.
- [ ] **Step 6: Implement**, following Rulings 5–7.
  - `pull(id)` sets `pulling`, arms the timeout and awaits `deps.pullHistory`.
  - `finally` clears the timeout and `pulling`.
  - On success, unless stopped, it updates `history` and then calls `maybePull(id)`. That call must come after `pulling` is cleared, so it sits after the `try`/`finally`, on the success path only.
  - On failure it calls `refuse()` only when `isSessionRefusal`, and pulls nothing more; the next tick retries (spec matrix, "Other failure").
  - `maybePull` is also called after each stored snapshot in `onmessage`, and in `watch` before its `if (decision !== 'reopen') return`, so every tick reaches it.
  - `stop()` aborts `pulling`.
  - `App` passes `room.history.entries`. `RoomPage` passes it into `applySnapshot` and keeps `position={view.history.length + 1}`.
- [ ] **Step 7: Run and see them pass.** Run `npm run test:unit`, `npm run typecheck` and `npm run lint`. Expected: all green.
- [ ] **Step 8: Prove the connection cases can fail.**
  - Drop the `inFlight` term from `shouldPull`: the table goes red.
  - Remove the `maybePull` after a successful answer: "pulls again at once" goes red.
  - Also call `maybePull` after a failure: "makes no second pull on a failure before the next tick" goes red.
  - Remove the `maybePull` from `watch`: "makes no second pull on a failure … which retries" goes red.
  - Call `refuse()` on any failure: "never takes a 404 …" goes red.
  - Revert each change.
- [ ] **Step 9: Commit** with the message `feat: pull the round history when the room's round moves`.

### Task 3: The snapshot drops the history

**Files:**
- Modify: `src/main/scala/com/lunatech/pointingpoker/actors/RoomSnapshot.scala`
- Modify: `RoomSnapshotSpec.scala`, `SnapshotContractSpec.scala`, `RoomSpec.scala` ("record the outcome with the issue being left"), `sse/SSESpec.scala` (`history = Nil`)
- Modify: `frontend/src/protocol/snapshot.ts`, `snapshot.test.ts` (the `base` fixture and the entry case), `connection.test.ts` (`frame`), `view.test.ts` (`snap`)
- Modify: `README.md`

**Interfaces:**
- Consumes: `EncodedHistorySpec` (Task 1) now holds the history-order case.

- [ ] **Step 1: Change the tests first.**
  - Delete `RoomSnapshotSpec`'s "carry the room's history, oldest first"; Task 1's encoder case covers it.
  - In "serialize exactly the agreed field set", drop `"history"` from the expected keys.
  - Delete `SnapshotContractSpec`'s `history` state; it lives in `HistoryContractSpec` now.
  - In `RoomSpec` "record the outcome with the issue being left", drop the `expectSnapshot(userProbe).history` assertion. The `GetData` assertion stays.
  - In `snapshot.test.ts`, move "accept an entry estimated or parked, and refuse one skipped" onto `historySchema` (`{ round: 1, entries: [{ issue: 'PP-1', outcome }] }`), so refusing Skip keeps its test.
- [ ] **Step 2: Run and see the field-set case fail.** Run `sbt "testOnly *RoomSnapshotSpec"`. It is expected to fail because the keys still include `history`.
- [ ] **Step 3: Implement.** Remove `history` from `RoomSnapshot` and `RoomSnapshot.of`, and from `build()`'s snapshot object. Remove `history` from every fixture that builds a snapshot: `frame`, `view.test.ts`'s `snap`, `snapshot.test.ts`'s `base` (the strict schema would refuse it) and `SSESpec`'s `RoomSnapshot(...)`.
- [ ] **Step 4: Run everything.** Run:
  ```
  sbt test
  npm run test:unit
  npm run typecheck
  npm run lint
  sbt styleCheck
  ```
  Expected: all green. `sbt test` refills both contract directories before the unit run.
- [ ] **Step 5: Run end to end in both browsers.** Run `npm run e2e`. The expectation is all green, and `e2e/history.spec.js`, `e2e/history-column.spec.js` and `e2e/layout.spec.js` are unchanged. A known flaky timeout (#610) is re-run once and reported if it repeats.
- [ ] **Step 6: Update the README** with the approved text below. Then re-check every citation in the files this branch changed (CLAUDE.md lesson).
- [ ] **Step 7: Commit.** `git add` the changes, along with the spec, this plan and `CLAUDE.md`'s two lessons, then commit with the message `feat: take the round history off the snapshot`.

## README text (for approval)

**Messaging**, after "…never reconstructs state from a sequence.": add the sentence "The round history is the one exception: it is not on the snapshot, and a client fetches it from `GET /rooms/{roomId}/history` whenever the snapshot's `round` is newer than the history it holds." The example's `"history": [ … ]` lines are removed.

**History paragraph**, replacing "`history` is the room's recorded rounds … for its own life.":

> `round` also versions the room's history, which `GET /rooms/{roomId}/history` answers as
> `{"round": 3, "entries": [{"issue": "PP-40", "outcome": {"type": "Estimate", "value": "8"}}]}`: the
> room's recorded rounds, oldest first, as they stand while that `round` is open: round 3's answer
> holds the rounds before it. Each entry's `issue` is the one
> the room left, and its `outcome` an `Estimate` with its `value` or `Parked`. Only `/next-issue`
> appends to it, and the room keeps its newest 100 entries for its own life.

**API table**, a row after `/events`:

> |`/rooms/{roomId}/history`        | GET    | none                  | Answers the room's recorded rounds and the `round` they were read at (see Messaging), with `Cache-Control: no-store`. Requires the session cookie |

**`/next-issue` row**: "append an entry holding the issue being left to `history`" becomes "append an entry holding the issue being left to the room's history".

**A paragraph of its own** after the "Command endpoints answer…" paragraph, since `/history` is not a command:

> `/history` answers `200` with the history and `401` without a session, including a valid name
> with no live room.
