# Pointing Poker

### Description
This project provides an HTTP + Server-Sent-Events (SSE) based pointing poker session.

### Messaging

Clients send commands as plain HTTP POST requests (see the API table below). The
server pushes room updates the other way, over a long-lived SSE stream opened on
`GET /rooms/{roomId}/events`. Every pushed message carries one complete
`RoomSnapshot` as its `data` payload, built for the participant receiving it.
There is one message type, so a client applies whatever arrives and never
reconstructs state from a sequence. The round history is the one exception: it is not
on the snapshot, and a client fetches it from `GET /rooms/{roomId}/history` whenever the
snapshot's `round` is newer than the history it holds. Json example:

```json
{
    "you": "9f3820e1-37aa-4602-8994-2ce1da8e1e54",
    "currentIssue": "PP-42",
    "votesRevealed": false,
    "round": 3,
    "users": [
        {
            "id": "9f3820e1-37aa-4602-8994-2ce1da8e1e54",
            "name": "John Doe",
            "seat": {"type": "Voter", "estimation": {"type": "Confirmed", "value": "5"}}
        },
        {
            "id": "c1d2a0b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
            "name": "Jane Roe",
            "seat": {"type": "Facilitator"}
        }
    ]
}
```

`you` is the identity the snapshot was built for, so a client never has to infer
which participant it is. `users` is ordered by `id`, the same order for every
recipient. `seat` is the participant's role: a `Voter` carries an `estimation`, and
a `Facilitator` holds no estimate and cannot vote. The round is complete when every
present voter has confirmed an estimate, with at least one voter present; facilitators
do not count. `votesRevealed` is stored on the server, set by `Show` and by the vote or
the `/role` switch that completes the round, and cleared by `Clear`, `Re-vote` and
`/next-issue`. While it is set the round is closed and the server discards any vote
it receives, so a changed mind needs a `Clear` or a `Re-vote` rather than another
vote. `round` is the room's round number: it starts at 1, only `/next-issue`
increments it, and `Clear` and `Re-vote` leave it. `round` also versions the room's
history, which `GET /rooms/{roomId}/history` answers as
`{"round": 3, "entries": [{"issue": "PP-40", "outcome": {"type": "Estimate", "value": "8"}}]}`: the
room's recorded rounds, oldest first, as they stand while that `round` is open: round 3's answer
holds the rounds before it. Each entry's `issue` is the one
the room left, and its `outcome` an `Estimate` with its `value` or `Parked`. Only `/next-issue`
appends to it, and the room keeps its newest 100 entries for its own life.

**Each snapshot is redacted for its recipient.** A voter's `estimation` is one of five
tags: `NoEstimation`, `ConfirmedHidden`, `UnconfirmedHidden`, `Confirmed` and
`Unconfirmed`. `value` is present on `Confirmed` and `Unconfirmed` only, on a
disclosed row that holds an estimate: the recipient's own, or any once
`votesRevealed` is set. `ConfirmedHidden` and `UnconfirmedHidden` mark a
withheld vote without its value, so a colleague's vote is not on the wire
before the reveal rather than merely unrendered. An `Unconfirmed` tag, hidden
or not, is a participant who has been asked to re-vote.

The stream also emits an SSE heartbeat comment every 15 seconds, so an idle
connection is not closed by the server's idle timeout.

### API

Available endpoints:

| Path                            | Method | Request body          | Description                                                          |
|---------------------------------|--------|-----------------------|----------------------------------------------------------------------|
|`/`                              | GET    | none                  | Load index with frontend                                             |
|`/create-room`                   | POST   | none                  | Creates a room and returns its name, for example `brave-golden-otter`, as plain text. Answers `503` when no free name is found |
|`/rooms/{roomId}/join`           | POST   | `{"name": "...", "role": "Voter"}` | Resumes the session the cookie already names, renaming it and taking the given role, or mints one with that role and sets a room-scoped session cookie. `role` is `Voter` or `Facilitator`. Answers `204` with no body, and creates the room when its id is absent |
|`/rooms/{roomId}/events?connectionId={uuid}` | GET | none      | Opens the SSE stream (`text/event-stream`) that pushes a `RoomSnapshot` on every room update, and joins the user to the room. The page mints the id once per page instance. Requires a valid session cookie from a prior `/join`; `401` otherwise, `400` without a connection id |
|`/rooms/{roomId}/history`        | GET    | none                  | Answers the room's recorded rounds and the `round` they were read at (see Messaging), with `Cache-Control: no-store`. Requires the session cookie |
|`/rooms/{roomId}/vote`           | POST   | `{"estimation": "..."}` | Casts the user's vote. Requires the session cookie                 |
|`/rooms/{roomId}/show`           | POST   | none                  | Reveals all votes in the room. Requires the session cookie           |
|`/rooms/{roomId}/clear`          | POST   | none                  | Clears all votes in the room. Requires the session cookie            |
|`/rooms/{roomId}/revote`         | POST   | none                  | Starts a new voting round. Requires the session cookie               |
|`/rooms/{roomId}/edit-issue`     | POST   | `{"issue": "..."}`    | Updates the room's current issue. Requires the session cookie        |
|`/rooms/{roomId}/next-issue`     | POST   | `{"round": 3, "issue": "...", "outcome": {"type": "Estimate", "value": "8"}}` | Moves the room on: records the outcome, clears every estimate, closes the reveal, replaces the issue and increments the round number, in one snapshot. `round` is the round the page saw open; applied only if it is the room's current one. `outcome` is an `Estimate` with its `value`, `Parked` or `Skip`; the first two append an entry holding the issue being left to the room's history, `Skip` records nothing. The server does not check the value against a deck. Requires the session cookie |
|`/rooms/{roomId}/role`           | POST   | `{"role": "Facilitator"}` | Switches the user's role, dropping any estimate they held; the same role changes nothing. Requires the session cookie |
|`/rooms/{roomId}/leave?connectionId={uuid}` | POST | none       | Ends the named connection's membership at once instead of after the grace period. Sent by `navigator.sendBeacon` on `pagehide` and by the Leave link |

Command endpoints answer what the room decided, with no body: `204` when applied,
`401` without a session (including a valid name with no live room), and `403` when the session
is no longer a member. `/vote` adds `409` for a revealed round or a facilitator's
vote, and `400` for a blank estimation. `/next-issue` adds `409` for a `round` that is not
the room's current one, and `400` for a blank `value` or an unknown `outcome` type. `/leave` answers `204` on every branch it
reaches past those two, and `400` without a connection id. `/join` and `/role` answer
`400` for a missing `role` or any value but `Voter` or `Facilitator`. A `{roomId}`
that is not three vocabulary words in order answers `404` on every endpoint, before
any room is consulted.

`/history` answers `200` with the history and `401` without a session, including a valid name
with no live room.

`GET /{roomId}` serves the same frontend index page, so a room link can be
shared directly. A room name in mixed case redirects to its lowercase form,
and any other name answers `404` with a page that suggests the intended name
when only one is close. `GET /{uuid}`, the pre-slug link form, answers `302`
to a room name derived from the UUID with `?moved=1`, which the page turns
into a banner asking for the link to be updated.

### Cookies

`/join` sets one cookie, scoped to `Path=/rooms/{roomId}`: a session token used to
authorize later requests to that room. It's `HttpOnly` (never read by JavaScript),
`SameSite=Strict`, and has no `Max-Age`/`Expires` (it's cleared when the browser
closes). As a strictly-necessary functional cookie (it exists only to operate the
session the user actively joined, not for tracking or analytics), it doesn't require
a cookie-consent banner under the ePrivacy Directive.

The session outlives any single connection. `/join` mints it and the room keeps
it for as long as the room itself lives, so a drop that outlasts the grace period
removes the participant from the list but leaves their token resolvable: the
browser's own `EventSource` retry rejoins under the same identity, with no reload
and no second entry in the list. Their vote does not survive that window, since
it is held against their membership. This holds for the room's last member too.
Their removal no longer stops the room, so their retry resolves and rejoins like
anyone else's. What bounds a room's life is idleness rather than membership: it
stops once it has held no connection for the `stop-after-idle` timeout, two hours
by default, counted from the end of the grace period that followed its last
connection.

This session cookie closes an identity-spoofing gap, not room access control: anyone
who knows a `roomId` can still call `/join` and legitimately participate in that
room. What it prevents is impersonating a specific existing member and acting
without ever having joined. Holding the token is enough to rejoin as that identity,
including after a grace-period removal, but not enough to act as it: every vote,
show, clear, revote, edit-issue and next-issue request still checks current membership, so a
removed member's still-resolving token cannot act until they have rejoined. Actual
room access control (e.g. limiting who can create or enter a room at all) is a
separate, unscheduled concern, closest to room-creation hardening. Nothing revokes
a token short of the room itself ending. Leaving does not, and before sessions
were retained it did so only as a side effect of the member record going, not by
design. A token copied out of a browser is therefore a valid rejoin credential for
that room's life, though still not a licence to act without rejoining; the cookie
holding it is cleared when the browser closes.

### Tech stack

This project uses:
  * React, TypeScript and Vite, under `frontend/`
  * pekko/pekko-http

### Open work

Open work, bugs and technical debt are tracked in the repository's [issues](https://github.com/lunatech-labs/lunatech-pointingpoker/issues).

### Working method

Changes are designed before they are built. `CLAUDE.md` describes the two lanes: a short change note for a small change, a spec and a plan for anything larger. Specs, notes and plans are Markdown files in `docs/superpowers/`.

They are written with Claude Code and its superpowers plugin (`superpowers@claude-plugins-official`): `brainstorming` produces a spec, `writing-plans` a plan, `subagent-driven-development` builds it, and `test-driven-development` runs throughout. The plugin is optional; any editor can write the same files.

### Testing

The Scala suite:

```
sbt test
```

There is also `npm run test:unit`, the Vitest suite under `frontend/src`. Its
contract test reads the snapshots `sbt test` writes to `target/contract/`, so it
runs after `sbt test`.

CI also runs `npm run typecheck` and `npm run lint`. The client's API types are
generated from tapir's OpenAPI document and committed, so a change to an endpoint
must run `sbt genOpenApi && npm run gen:api` and commit what changes under
`frontend/src/protocol/generated/`; CI regenerates them and fails on any
difference.

There is also a Node testkit under `testkit/`, exercised by `node --test`. It contains a
stub buffering proxy that reproduces the response-scanning appliance a customer reported,
a harness that starts the packaged app, and voters that join a room and vote over the
protocol without a browser, for the cases that need a full room:

```
npm test
```

Both node suites run the staged binary rather than `sbt run`, so both stage first. `npm test`
and `npm run e2e` each do that themselves through an npm pre-hook, which is now
`npm run build && npm run stage`, `stage` being `sbt "; coverageOff; Universal/stage"`. A no-op
stage costs about four seconds. Invoke `node --test` or `npx playwright test` directly and you
skip both, which means you test whatever was staged last.

`coverageOff` is insurance rather than a requirement in this form: enabling coverage is a
session setting, so a separate `sbt` invocation recompiles without instrumentation anyway.
It earns its place if you ever stage from the same sbt shell that ran `qa`, where the
instrumented classes do get packaged and no scoverage runtime is staged to satisfy them.

The browser suite under `e2e/` drives the same packaged app through the stub in Chromium and
Firefox, one app and one stub per Playwright worker:

```
npm ci
npx playwright install-deps chromium firefox
npx playwright install chromium firefox
npm run e2e
```

Cases that pin behaviour the app gets wrong today are marked `test.fail()` and annotated with
the step that fixes each, so the suite is green until a fix lands and then reports its own
annotation as stale. A case annotated for step N is expected to flip when step N lands, and one
that still fails after that step is a case to investigate rather than an annotation to leave. A
case reported as "expected to fail, but passed" means the fix arrived: drop the annotation in
the same change.

The stub also runs standalone, so the failure can be reproduced by hand. Start the app with
plain-HTTP cookies, or the room will fail to populate for the unrelated reason in "Running
locally" below and the reproduction will look successful when it is not:

```
SECURE_COOKIES=false sbt run
UPSTREAM=http://localhost:8080 node testkit/stub.js --buffering
```

It prints its own address; point a browser at that instead of the app. The page itself still
loads, because it is a finite response the stub releases whole. What fails is the room: the
browser stays on the Create page and never displays the room at all, since the client switches
views only when the first SSE message arrives and the stream never ends, so the stub releases
nothing and destroys the connection at its deadline. That is the customer's reported symptom,
against a modelled appliance rather than a measured one: the stub's deadline is a placeholder
rather than a measurement of theirs. It is also why the reproduction test asserts against
`/rooms/{roomId}/events` rather than `/`. Buffering can be switched at runtime with
`/__stub/buffering?mode=on` and `?mode=off`, which affects later requests rather than ones
already in flight. Recovering needs no reload: `EventSource` retries on its own, so the page
moves from Create to the room a second or two after `?mode=off`.

### Running locally

The page needs Node, the version in `mise.toml` (`mise install`) or any Node of
that major. There are two dev modes. For page work, run `SECURE_COOKIES=false sbt
run` and `npm run dev` in two terminals and open Vite's address: it hot-reloads
and forwards `/rooms` and `/create-room` to port 8080, SSE included. It does not
reproduce the not-a-room page or the UUID redirect, which the e2e suite covers.
For backend work, run `npm run build` once and then `sbt run` alone on port 8080.
Without a build, `/` answers `503` with "The page is not built: run `npm run
build`".

`SECURE_COOKIES` defaults to `true`, which marks the session cookie `Secure` (the
browser will not send it back over a plain-HTTP connection). Local development that
isn't served over HTTPS needs:

```
SECURE_COOKIES=false sbt run
```

Without this, `/join` will appear to succeed but every subsequent request will get a
`401`, since the cookie set by `/join` never comes back on `/events`.

### Deployment

**A push to `production` deploys.** Clever deploys from that branch, not
`main`. To deploy, go to Actions → Deploy → Run workflow on `main`. The
`production` ruleset refuses deletion, force pushes and commits whose `test`
and `style-check` have not passed, admins excepted.

If a deploy does not go through:

- When the button refuses although CI has passed: wait and click again. A
  check can still read "in progress" after its job has finished, until
  GitHub catches up.
- When Clever's build fails after the push: retry it in Clever, with
  Re-deploy in the console or `clever restart --commit <full hash>`.
  Clicking Deploy again only says there is nothing to deploy, since
  `production` already holds the commit.

To roll back, redeploy a previous build in Clever's console. Only if
`production` holds a commit that is not on `main` does an admin force-push it
back to a commit on `main`.

**Do not let a reverse proxy buffer the SSE response.** The server pushes room
updates over a long-lived `text/event-stream` on `GET /rooms/{roomId}/events`. A
proxy that buffers response bodies holds those frames until its buffer fills or
the connection closes, so the room appears frozen and then updates in a burst.
The symptom looks like a server bug and is not one.

The app sets `Cache-Control: no-cache` and `X-Accel-Buffering: no` on that
response, which nginx honours. Other proxies need their own setting:

| Proxy | Setting |
|-------|---------|
| nginx | Honours `X-Accel-Buffering: no`. Otherwise `proxy_buffering off;` in the location block |
| Apache `mod_proxy` | `mod_proxy_http` does not buffer responses by default. No `mod_deflate` on this path |
| HAProxy | Buffers responses but streams them, so no change is needed |
| Envoy | No response buffering by default. Do not enable the buffer filter on this route |

Response-scanning appliances are the harder case, since they may buffer to
inspect the body regardless of headers. `testkit/stub.js` reproduces one locally
and the testing section above says how to run it.

The page is built before sbt by `clevercloud/build-frontend.sh`, which Clever
runs as `CC_PRE_BUILD_HOOK`. `application.conf`'s `index-path`
(`frontend/dist/index.html`) is the one setting, and the `/assets/` files
beside it are served `immutable` for a year, since each name carries a content
hash and the revalidated page names the new files after a deploy.

**A restart ends every room, and a page that was open recovers on its own.**
Rooms and the sessions that reach them live in the process's memory, so a
deploy takes them with it. A stream the new process refuses closes for
good, and a closed stream sends a page to check the app on the next
tick; one that merely goes silent is reopened instead. A rolling deploy
can also leave a stream pinned to an old instance still draining while a
command lands on a newer one that has never heard of the session; that
command's own 401 checks the app right away rather than waiting on a
stream that may never go quiet. Once the app answers, a page that had
reached the room reloads itself and comes back to "Reconnected. Please
check your vote.", while one that never reached it stays put and shows
"Your session has ended. Please reload the page to rejoin." instead, so
a refusal every load repeats cannot loop. This is also why the wire
format carries no version field: no session outlives the server that
served it. A page open across a wire change takes the same reload path,
since an unparsable snapshot closes its stream just as a refusal does.

