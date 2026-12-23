# Change note: Dependabot's limit on open npm PRs

**Lane:** light. Judged by Dependabot's next npm check, which opens the updates
the default limit held back.

**Problem.** Dependabot opens at most 5 version-update PRs per ecosystem by
default. With 5 npm PRs open, its weekly npm check did not run at all and
nothing reported it: from 2026-10-09 to 2026-11-02, and from 2026-11-13 to
2026-12-23. The GitHub Actions check ran every week meanwhile. The second gap
hid Playwright 1.66, which fixes a Firefox crash that kept 1.65 from merging
(#570). A check started by hand on 2026-12-23, with no npm PR open, prepared 10
updates; only 4 became PRs (#597 to #600). Why 4 and not 5 is not known.

**Acceptance.** After the merge, a check runs and the updates still missing get
their PRs, `@playwright/test` among them.

**Decision.** `open-pull-requests-limit: 15` for npm: above the 10 updates that
six weeks without a check produced. Security updates do not count towards the
limit. GitHub Actions keeps the default, having never come near it.

**Considered.** Grouping minor and patch updates into one PR: fewer CI runs and
no lockfile conflicts between PRs, but one bad update, such as Playwright 1.65,
blocks the whole group. Keeping 5 and merging sooner: the stall stays silent.

**Tests.** None: only Dependabot reads this file. After the merge, check its
run and the PRs it opens.

**Review:** no wave, agreed with the user for a one-line setting.
