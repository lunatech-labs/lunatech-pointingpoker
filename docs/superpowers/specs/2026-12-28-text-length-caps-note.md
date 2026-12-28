# Change note: Text length caps

**Lane:** light. Step 1 of #503's stack, before the rate limiter and its refusal message.

**Problem.** The server bounds no name, issue or estimation, only Pekko's 8 MB body default:
one forged request can store a huge issue that every stream and the room's history then carry.

**Acceptance.** A name over 50, an issue over 1000 or an estimation over 16 gets 400 before the room;
a body over 16 KiB, whole or chunked, gets 413. Inputs stop at the caps; a stored name is cut.

**Decision.** Caps: name 50, issue 1000, estimation 16, in UTF-16 units as `String.length` and
`maxLength` count them; the deck's longest value is 3, and #535 owns scale validation. A `Limits`
object in `Requests.scala` holds them and the body limit. `Validator.maxLength` caps
`JoinRequest.name`, both issues and `VoteRequest.estimation`; `Choice`'s validator gains a case.
`withSizeLimit(16 KiB)` wraps `API.route`, so the route test proves it; hard-coded, since a next
issue at the caps, fully escaped, is 6.2 kB and an override below that would refuse it.
`LobbyForm`'s name, `IssueEditor` and `NextIssueDialog` take `maxLength` from `limits.ts`, which
reads the caps tapir writes into `generated/openapi.json` (+1 kB gzipped): `Limits` is the only
source. `storedName` cuts the name read from `localStorage`. Pekko logs a refused body at ERROR.

**Tests.** `APISpec`: per capped field, the cap passes and one more gets 400 with nothing sent to
the room; an over-limit body gets 413 whole and chunked; a next issue at the caps passes. e2e,
both browsers: typing cap + 1 into each input keeps cap and submits; a stored 51-character name is
cut where offered and joins. `LONG_NAME` (`layout.spec.js`) drops to 50, the 30-W estimates there
and in `history-column.spec.js` to 16, each re-proved red without its layout rule.

**Review:** one wave, 3 lenses (Sonnet). Failure modes 3 material, all accepted (stored name, e2e
stress values, chunked body), simplicity 0, consistency 1 (stored name); wording accepted. Over the
light-lane limit; the user kept the lane, as none adds state or a decision.
