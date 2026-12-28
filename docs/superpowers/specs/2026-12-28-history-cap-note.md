# Change note: Round history cap

**Lane:** light. A sub-step of #503's caps, before the rate limiter it bounds the room size for.

**Problem.** A room's history grows by an entry per next issue with an outcome, without limit, and
every snapshot carries it all. A spike: 2.22 KiB of heap an entry at the text caps; 2,000 entries make
a 4 MiB snapshot, 185 ms to encode per member per change. A limiter bounds the pace, not the total.

**Acceptance.** A room keeps its newest 100 entries; it logs once at INFO when its history fills; the
wire is unchanged. Accepted past the cap, which no observed session nears: untitled rows renumber, the
next dialog's position stays 101, "Rounds · 100" stays, and the list stops sticking to its end.

**Decision.** Cap 100. Clever's access logs, 2026-11-01 to 12-28: 88 sessions ended a round, with
median 3, p90 10 and max 16 rounds (clear plus next issue); 100 takes 11 h at the median 6.6 min.
Worst room 0.22 MiB, snapshot 0.6 MiB fully escaped. `RoomState.history` becomes a
`BoundedVector[Entry]` of `RoomState.historyLimit`, a room rule unlike `Limits`. New
`actors/BoundedVector.scala`: a `final case class` over a `Vector`, private constructor, built by
`empty(limit)` and `appendedAll` (keeps the newest), read by `toList` and `isFull`. Over a bare
`takeRight` (rule unnamed), `CircularFifoQueue` or `EvictingQueue` (mutable, while `RoomData` is shared
with snapshots). Room's `NextIssue` case logs "history reached its cap" when not full before and full
after: once per room, no new state. INFO, as a genuine room filling it is no fault.

**Tests.** `BoundedVectorSpec`, small limit: order kept, newest kept past it, `isFull` at it only.
`RoomSpec`, one looped case: 2 × limit next issues from empty, each under `LoggingTestKit` (the line on
the filling step only) with a `GetData` check of the newest entries. Re-proved red per mutation.

**Review:** one wave, 3 lenses (Sonnet). Failure modes 3 material (cap effects, accepted; log test gap,
the loop); simplicity 0; consistency 1 (cap effects); wording accepted. Over the light-lane limit; the
user kept the lane, as it adds no state or protocol change.
