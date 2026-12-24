# Change note: cache sbt's downloads in CI

**Lane:** light. Judged by CI: once the caches exist, sbt starts without
downloading itself or the Scala libraries.

**Problem.** Both CI jobs download sbt and the Scala libraries on every run:
`sbt/setup-sbt` caches only its runner and sbt 2's disk cache. On 2026-12-23
`sbt qa` failed twice (#570's rerun, #604's first run) after 17 minutes of HTTP
429 from Maven Central and repo.scala-sbt.org.

**Acceptance.** Once the caches are saved, each job's `Set up JVM` logs `Cache
restored from key`, no sbt step logs `[launcher] getting org.scala-sbt sbt`, and
`gh cache list` shows the test job's entry well above style-check's: sbt logs no
library downloads, so size stands in for them.

**Decision.** `cache: 'sbt'` on both jobs' `actions/setup-java` step, caching
`~/.ivy2/cache`, `~/.sbt` (where sbt boots) and `~/.cache/coursier`. Its key
names no job, so the quicker style-check would save first and the test job's
libraries would never be cached: style-check adds `.scalafmt.conf` to its key.
Only a green job saves, on an exact key, so the first green run after a build
change downloads everything.

**Considered.** An `actions/cache` step with a fallback key, worth it only if a
Scala Steward PR hits a 429. Caching in the test job alone leaves style-check exposed.

**Tests.** None. Check the PR's rerun and main's second run after the merge.

**Review:** failure modes 2 material, 2 accepted; simplicity 1, 1; consistency
2, 2; the second material finding, a wrong run to check, stayed light by the user's call.
