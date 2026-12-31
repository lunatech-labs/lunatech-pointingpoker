# History pull

Date: 2026-12-31
Status: Approved
Issue: #503 (DoS protection), its second step

## Purpose

Every change today sends the whole round history to every stream, and each stream encodes its own
copy. A worst-case history (100 entries at the issue cap, every character escaped) is about 0.59 MiB
on the wire; 300 streams on such a room cost 3.4 CPU s and 180 MiB per change, and stalled streams
on one room ran the server out of memory (measured locally on 2026-12-30 with production's JVM
options). The history differs from the rest of the snapshot on every axis: it is large, changes once a
round, only grows, and is immutable at a given round. The rest is small, changes on every vote and is
replaced whole.

This change moves the history out of the snapshot. The snapshot keeps `round`, which already moves on
every history change; a client that sees a new round fetches the history once, from one encoded copy
the room keeps per round. Votes then send kilobytes, each fetch is paid by the fetcher (#503's
limiter, the next step), a stalled client fetches nothing, and a client that fell behind fetches only
the latest.

The target architecture planned this move (`2026-08-31-protocol-target-architecture-design.md`, §2
Wire format, "Reverses if history ever outgrows the participant list": the history "moves to a
`GET /rooms/:slug/history` fetched when the view opens"). This change fires that reversal, fetching on
a round change rather than when a view opens, as the panel is always shown. It amends §2's "One
message type, complete state" (the stream still sends one complete snapshot as its only message, but
the history arrives by pull) and §3's "Round history, within the session" ("It travels on the snapshot
rather than through an endpoint of its own").

It amends round history decision 2 (`2026-11-16-round-history-design.md`, "The room keeps it"): the
room still keeps the history, but the snapshot no longer carries it; and that spec's Documents section,
whose README requirement for `history` this change replaces. The page shows the same panel and dialog;
the phone panel's matrix row "a snapshot without new entries" now reads as a pull answer without them;
in the dialog's matrix a pull answer joins "a snapshot": in Open the legend's position follows it,
Sending keeps the short form from the submit.

Neither spec is edited. Out of scope: the limiter, room limits (R, K), and the position shown once the
history is full (it stays at 101, as today).

## Terms

- **Round**: `RoomState.roundNumber`, sent as the snapshot's `round`. An `Int`, 1 when a room is
  created, raised by one by each accepted Next issue and by nothing else.
- **Pull**: one `GET /rooms/<slug>/history` request from the page.
- **Held history**: the entries the page shows and the **held round** they were read at; round 0 and
  no entries before the first pull succeeds.
- **Behind**: the latest snapshot's round (0 before the first snapshot) is greater than the held round.

## Decisions

1. **The snapshot loses `history`; `round` is the history's version.** The history changes only in
   Next issue, so the history at a given round never changes. The snapshot's other fields stay as they
   are, and no field is added. A Skip raises the round without changing the history, so it costs every
   page one needless pull of an unchanged history; accepted, as a dedicated version would add a counter
   to `RoomState` and a field to the snapshot. A later feature that changes the history outside Next
   issue adds a version then.

2. **The endpoint.** `GET /rooms/<slug>/history`, the `session` cookie as the stream reads it
   (the cookie's path `/rooms/<slug>` covers it). The answer is `200` with
   `{ "round": 7, "entries": [{ "issue", "outcome" }] }`, entries oldest first and encoded exactly as
   the snapshot's `history` is today, and `Cache-Control: no-store`. No cookie, an unknown token or no
   such room: `401`, as the stream answers. The pull carries the token to the room, which resolves it as
   it resolves `ValidateToken`; for a missing room the room manager answers `401` and creates none,
   unlike `RequestSession`. Access is the stream's: any session the room resolves, member or not; none
   otherwise. Declared in `Endpoints` with its JSON schema, so the OpenAPI and the generated frontend
   types carry it; how tapir serves the pre-encoded bytes under that schema is the plan's choice.

3. **The room serves one encoded copy per round.** The room actor answers a pull with the encoded
   body for its current round, encoding it on the first pull at a round and keeping it until the round
   moves or the room stops. A pull at a round already encoded costs no encoding. The encoding is a pure
   function of (round, history), outside the actor, so its output is tested without one. No timer: at
   the room limit (R = 20 rooms per IP, a later step) one IP's held copies reach about 12 MiB
   (20 × 0.59 MiB), already counted in the per-IP worst case the limiter is sized against (about
   27 MiB: rooms 6.5, held copies 12, streams 8). A pull re-arms the room's idle timer, as any room
   message does.

4. **The page pulls while behind, one pull at a time.** A pure predicate, `shouldPull(latestRound,
   heldRound, inFlight)`, true when behind and no pull is in flight, as `decide` in `connection.ts`
   decides the watchdog. It is checked on each snapshot, on each tick of the connection's existing 5 s
   watchdog (`TICK_MS`), and when a pull answers `200`; never once the connection is stopped. A `200`
   answer becomes the held history, whatever its round: a pull starts only while behind and the room's
   round only rises (a room that stops and comes back starts at 1, but under a new session, so its old
   pages get `401`), so an answer is never older than the held round. A `401` takes a command's
   refusal path (`isSessionRefusal`, then `connection.refused()`), which checks the page and reloads it.
   Any other outcome is a failure, retried at the next tick: a network error, the 10 s timeout, a body
   that fails the schema, or any other status (404, 5xx, 429). Stopping the connection aborts a pull in
   flight. No new timer; the only new state is the held history and whether a pull is in flight, with
   its own abort handle, never `connection.ts`'s `fetching`, which means a page check to `decide` and
   `refused()`.

5. **The page shows the held history.** `view.history` and the dialog's position come from the held
   history, not the snapshot. Until the first pull succeeds the page shows no panel, as for an empty
   history, and the dialog's position is 1.

## States and events (page)

"Behind" is computed (Terms), so the page's only pull state is whether a pull is in flight.

| In flight | Snapshot | Tick | Answer `200` | Answer `401` | Other failure | Stream lost or reconnecting | Connection stopped |
|---|---|---|---|---|---|---|---|
| no | note its round; pull if behind | pull if behind | cannot happen | cannot happen | cannot happen | no change; ticks still check | nothing more |
| yes | note its round | nothing | hold it; pull at once if still behind | refused path; the page stays behind, so ticks pull again until it reloads or is stopped | nothing; the next tick retries | no change; the pull finishes on its own | abort; nothing more |

A `401` repeated on later ticks calls `refused()` again, which is intended: it re-sets the lost banner
and starts no second page check while one is in flight (its `fetching` guard). This makes a pull's
`401` another way a page whose stream is pinned to a draining instance gets reloaded, as a command's
`401` already is (the comment on `refused()`).

## Accepted races

- **Behind for a round trip.** Between a snapshot that raises the round and its pull's answer, the
  panel shows the previous history. On join or reload, the panel appears one round trip after the page.
- **Stale position after a failed pull.** A page whose pull failed keeps the previous history until a
  retry, started at the next tick (up to 5 s), succeeds. Opening Next issue in that window shows a
  position too low, and the submitted legend keeps it; the position shows only for a blank issue
  ("Round ‹position›") and is never sent, so nothing wrong is recorded. Needs one person, a failed pull
  and a blank issue; accepted. The request's `round` is unaffected by the pull.
- **Slow link.** Below about 0.5 Mbit/s, a worst-case body (Purpose), which only a hostile member
  produces, cannot arrive within the pull's 10 s timeout. That page shows the previous history, or none
  and position 1 if it joined on that link, and retries at the first tick after each 10 s abort,
  downloading what arrives in 10 s each time. A real
  full history (about 10 KiB) arrives within 10 s at about 10 kbit/s; accepted.

## Broadcast and fetch cost

Figures from the spike and the caps (#609: name 50, issue 1000, estimation 16 UTF-16 units); a
character escaped as `\u0001` takes 6 bytes. Inferred, not measured.

- **Snapshot, worst case:** a participant is about 120 bytes of JSON plus a 50-character name and a
  16-character value, so up to about 0.5 KiB escaped; with K = 300 sessions per room, so at most 300
  participants (not yet enforced; the room-limits step), and an escaped issue, about 160 KiB. Typical: 10 people, short names, about 1.5 KiB.
- **Growth per action:** a join adds one participant to every later snapshot, bounded by K; a vote or
  an issue edit changes a field in place. The history no longer grows the snapshot.
- **Cost per broadcast:** snapshot size times streams: worst case 160 KiB × 60 streams (one IP's S) is
  about 9.4 MiB per change, against about 45 MiB with the history in it. Typical: 1.5 KiB × 10.
- **Pull:** up to 0.59 MiB, once per page per round; 300 pages fetch about 180 MiB after one Next issue
  in a worst-case room, each pull costing its page one token. A hostile IP pulling at the limiter's
  long-term rate (5/s) sends about 3 MiB/s; bounding that is the limiter's job (#503's next step).
- **Held copy:** one per room, at most 0.59 MiB, beside the history itself (100 × 2.22 KiB).

## Tests

Each new or changed test is proved able to fail by breaking the mechanism it names.

- **Server, encoding:** the body for (round, history) carries the round and the entries oldest first,
  as the snapshot's `history` encodes them today; an empty history gives `"entries": []`.
  `RoomSnapshotSpec`'s "carry the room's history, oldest first" moves here, and its "serialize exactly
  the agreed field set" drops `history`.
- **Server, room:** a pull answers the current round and history; two pulls at one round get the same
  encoded copy (one encoding); after Next issue the pull answers the new round; after a Skip, the new
  round with the same entries; an unknown token gets `Unresolved`.
- **Server, endpoint:** `200` with `Cache-Control: no-store` and the JSON body; `401` without a cookie,
  with an unknown token, and for a room that does not exist; and after that last pull no room exists
  for the slug.
- **Contract:** a new `HistoryContractSpec` writes history answers through the production encoder to
  `target/contract-history/`, emptying only that directory, and a new `history.contract.test.ts` parses
  each with a strict history schema. `SnapshotContractSpec`'s "history" state moves there (an Estimate
  entry, and a Parked one with a blank issue). A sibling directory, not a subdirectory: the snapshot
  spec's `beforeAll` deletes each entry of `target/contract/` and cannot delete a directory with files.
- **Page, predicate:** behind and idle pulls; current, or a pull in flight, does not; no snapshot yet
  (latest 0, held 0) does not; held ahead of latest (an answer newer than the last snapshot) does not.
- **Page, connection:** a snapshot with a new round triggers one pull; an answer fills `view.history`;
  a `200` still behind pulls again at once; a failure makes no second pull before the next tick, which
  retries; a pull that never answers is abandoned at the 10 s timeout and the next tick pulls; a `401`
  reaches `connection.refused()`; stopping aborts the pull in flight, and a `200` still behind that
  resolves after the stop starts no second pull.
- **End to end:** the history specs (`e2e/history.spec.js`, `e2e/history-column.spec.js`, the history
  cases in `e2e/layout.spec.js`) pass unchanged, both browsers: they assert the page, not the wire.

## Delivery

One PR, server and page together, as the wire changes for both. After a plain restart, a page left
open gets `401` (sessions are in memory) and reloads onto the new build; a stale page that still
received a snapshot without `history` would refuse it by schema and take the same path. The other way
is safe too: the lenient `snapshotSchema` ignores unknown keys, so a new page accepts an old snapshot
that still carries `history`.

During a rolling deploy, a new page whose session and stream are on the old instance may pull from
either instance. The old one answers `404` (the route is new): a failure, retried each tick. The new
one answers `401` (it does not know the session): the refused path reloads the page, as a command's
`401` does. When the old instance stops, its stream fails with `401` and the page reloads, as
today.

## Documents

The README, in the same PR: its "Messaging" section says the history is fetched on its own when
`round` changes; its snapshot example and history paragraph lose `history`; in its API section the
table gains `GET /rooms/{roomId}/history`, the `/next-issue` row's "append … to `history`" names the
pulled history, and the status paragraph below the table gives the pull's answers (`200`, `401`).
The `/events` row stays: the stream still pushes a complete snapshot. The exact text is drafted in
the plan.
