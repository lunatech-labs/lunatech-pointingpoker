import {
  test,
  expect,
  ESTIMATIONS,
  ISSUE_240,
  LONGEST_ID,
  NAMES,
  avatar,
  connectionLost,
  copyHint,
  checkEstimate,
  deck,
  estimateRow,
  expectFits,
  expectLiveRegion,
  historyList,
  historyPanel,
  historyRows,
  historyToggle,
  inRoom,
  issueBox,
  issueEdit,
  issuePanel,
  issueText,
  lobbyPanel,
  markRegion,
  messages,
  movedBanner,
  nameInput,
  nextButton,
  nextDialog,
  nextIssueUrl,
  nextStatus,
  nextSubmit,
  participantEntries,
  participantEntry,
  phaseLine,
  phaseWord,
  readBoxes,
  recordRounds,
  restartNotice,
  roomIdInput,
  roundBar,
  roundSlot,
  setIssue,
  switchTo,
  table,
  tallyEntries,
  vote,
  votedMark
} from './fixtures.js'

// The floor and the comfort target of the wide layout (parent's step 4).
const floor = { width: 1280, height: 600 }
const comfort = { width: 1280, height: 680 }

// Two lines at 1280 px in both browsers, measured on room.html.
const TWO_LINES =
  'Rework the login page so that a returning user lands on their last room, and keep the room ' +
  'list in sync'
// The middle layout's two lines at 860 px, measured: TWO_LINES wraps to three below 1040.
const TWO_LINES_MIDDLE = TWO_LINES.slice(0, 66)
// Three of ISSUE_240, cut to 600.
const LONG = [ISSUE_240, ISSUE_240, ISSUE_240].join('. ').slice(0, 600)

// The voters besides the page, which is one of them on the voter's page.
const others = (role, count) => (role === 'Voter' ? count - 1 : count)

// One case per viewport and page, each viewport its own group so test.use can set it.
const ROLES = ['Voter', 'Facilitator']
const cases = (title, { viewports = [floor, comfort], roles = ROLES }, body) => {
  for (const viewport of viewports) {
    for (const role of roles) {
      test.describe(() => {
        test.use({ viewport })
        const size = `${viewport.width} by ${viewport.height}`
        test(`${title}, ${size}, on the ${role.toLowerCase()}'s page`, async ({
          join,
          voters,
          room
        }) => body({ join, voters, room, role, viewport }))
      })
    }
  }
}

const fill = async (join, voters, role, count) => {
  const { page } = await join('Alice', { role })
  const joined = others(role, count) ? await voters(NAMES.slice(0, others(role, count))) : []
  await expect(participantEntries(page)).toHaveCount(count)
  return { page, joined }
}

const grow = async (page, voters, role, from, to) => {
  await voters(NAMES.slice(others(role, from), others(role, to)))
  await expect(participantEntries(page)).toHaveCount(to)
}

// The premise of the floor's cases: the issue's heading is two of PP-1's lines tall.
const setTwoLines = async (page, text = TWO_LINES) => {
  await setIssue(page, 'PP-1')
  const one = (await readBoxes(page, { issue: issueText(page) })).boxes.issue.height
  await setIssue(page, text)
  const two = (await readBoxes(page, { issue: issueText(page) })).boxes.issue.height
  expect(Math.round(two / one), `${two} px over ${one} px`).toBe(2)
}

// Every voter but the last protocol voter, so the round stays open; the page's value is
// distinct below 14 voters.
const voteAllButOne = async (page, role, joined) => {
  if (role === 'Voter') await vote(page, ESTIMATIONS[joined.length % 13])
  await Promise.all(joined.slice(0, -1).map((voter, i) => voter.vote(ESTIMATIONS[i % 13])))
  await expect(votedMark(table(page))).toHaveCount((role === 'Voter' ? 1 : 0) + joined.length - 1)
}

const voteLast = async (page, role, joined) => {
  await joined.at(-1).vote(ESTIMATIONS[(joined.length - 1) % 13])
  await expect(phaseWord(page)).toHaveText('Revealed')
  const count = joined.length + (role === 'Voter' ? 1 : 0)
  await expect(tallyEntries(page)).toHaveCount(Math.min(count, 13))
}

// The page's parts; the slot holds the deck or the progress while voting, the result once revealed.
const parts = page => ({
  header: page.getByRole('banner'),
  issue: issueText(page),
  slot: roundSlot(page),
  bar: roundBar(page),
  table: table(page)
})

const entries = (page, count) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [`entry ${i}`, participantEntries(page).nth(i)])
  )

// The first entry's width, which follows the entries' scale.
const firstWidth = async page =>
  (await readBoxes(page, { first: participantEntries(page).first() })).boxes.first.width

const within = (box, frame) =>
  box.x >= frame.x - 0.5 &&
  box.y >= frame.y - 0.5 &&
  box.x + box.width <= frame.x + frame.width + 0.5 &&
  box.y + box.height <= frame.y + frame.height + 0.5

// Each named box within the viewport, and within the table's box too when inTable says so.
const expectInView = (read, viewport, names, inTable = false) => {
  const frame = { x: 0, y: 0, ...viewport }
  const cut = names.filter(
    name =>
      !within(read.boxes[name], frame) || (inTable && !within(read.boxes[name], read.boxes.table))
  )
  expect(cut, JSON.stringify(read.boxes)).toEqual([])
}

// The boxes or fields of after that differ from before by more than half a pixel.
const moved = (before, after, fields = ['x', 'y', 'width', 'height']) =>
  Object.keys(before).flatMap(name =>
    fields
      .filter(field => Math.abs(after[name][field] - before[name][field]) > 0.5)
      .map(field => `${name}.${field}: ${before[name][field]} -> ${after[name][field]}`)
  )

const overlap = (a, b) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.5 &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.5

cases('no scroll at the floor', {}, async ({ join, voters, role, viewport }) => {
  const { page, joined } = await fill(join, voters, role, 14)
  await setTwoLines(page)
  await voteAllButOne(page, role, joined)
  const voting = await readBoxes(page, parts(page))
  expect(voting.scrolls).toBe(0)
  expectInView(voting, viewport, Object.keys(voting.boxes))
  await voteLast(page, role, joined)
  const revealed = await readBoxes(page, parts(page))
  expect(revealed.scrolls).toBe(0)
  expectInView(revealed, viewport, Object.keys(revealed.boxes))
})

// The 4c1-wide plan's R6: a one-line issue, as 3b1 measured; with the two-line one the mockup
// itself clips 7 of 14.
cases(
  'every entry in view at the comfort target',
  { viewports: [comfort] },
  async ({ join, voters, role, viewport }) => {
    const { page, joined } = await fill(join, voters, role, 14)
    await setIssue(page, 'PP-1')
    const read = () => readBoxes(page, { table: table(page), ...entries(page, 14) })
    await voteAllButOne(page, role, joined)
    const voting = await read()
    expectInView(voting, viewport, Object.keys(entries(page, 14)), true)
    await voteLast(page, role, joined)
    const revealed = await read()
    expectInView(revealed, viewport, Object.keys(entries(page, 14)), true)
  }
)

// The table keeps its 5 rem, and the slot and the round bar scroll wholly into view.
const scrollsAndCutsNothing = async (page, viewport) => {
  const read = await readBoxes(page, parts(page))
  expect(read.boxes.table.height).toBeGreaterThanOrEqual(5 * read.rem - 0.5)
  expect(read.scrolls).toBeGreaterThan(0)
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const scrolled = await readBoxes(page, parts(page))
  expectInView(scrolled, viewport, ['slot', 'bar'])
}

cases(
  'a longer issue scrolls the page and cuts nothing',
  { viewports: [floor] },
  async ({ join, voters, role, viewport }) => {
    const { page, joined } = await fill(join, voters, role, 14)
    await setIssue(page, LONG)
    await voteAllButOne(page, role, joined)
    await scrollsAndCutsNothing(page, viewport)
    await voteLast(page, role, joined)
    await scrollsAndCutsNothing(page, viewport)
  }
)

cases(
  'a window below the floor scrolls the page and cuts nothing',
  { viewports: [{ width: 1280, height: 450 }] },
  async ({ join, voters, role, viewport }) => {
    const { page, joined } = await fill(join, voters, role, 14)
    await setTwoLines(page)
    await voteAllButOne(page, role, joined)
    await scrollsAndCutsNothing(page, viewport)
    await voteLast(page, role, joined)
    await scrollsAndCutsNothing(page, viewport)
  }
)

// The 4c1-wide plan's R10: a room of 4 fits above 1 and below the cap at the floor, so a slot
// that changes height at a reveal shows.
cases("the entries' scale holds through a reveal", {}, async ({ join, voters, role }) => {
  const { page, joined } = await fill(join, voters, role, 4)
  await voteAllButOne(page, role, joined)
  const voting = await firstWidth(page)
  await voteLast(page, role, joined)
  const revealed = await firstWidth(page)
  expect(Math.abs(revealed - voting), `voting at ${voting} px`).toBeLessThanOrEqual(0.5)
})

// The entries' scale as their list carries it, read without waiting for the fonts.
const scale = page =>
  table(page)
    .getByRole('list')
    .evaluate(list => parseFloat(list.style.getPropertyValue('--s')))

cases(
  'a shorter window refits the entries',
  { viewports: [{ width: 1280, height: 1000 }] },
  async ({ join, voters, role }) => {
    const { page } = await fill(join, voters, role, 14)
    // The fit runs in the observer's callback, a frame after the 14th entry lands.
    await page.evaluate(
      () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
    const tall = await scale(page)
    const short = { width: 1280, height: 680 }
    await page.setViewportSize(short)
    await expect.poll(() => scale(page), `from ${tall}`).toBeLessThan(tall)
    const read = await readBoxes(page, { table: table(page), ...entries(page, 14) })
    expectInView(read, short, Object.keys(entries(page, 14)), true)
  }
)

cases('a room of 1 is drawn larger than a room of 14', {}, async ({ join, voters, role }) => {
  const { page } = await fill(join, voters, role, 1)
  const alone = await firstWidth(page)
  await grow(page, voters, role, 1, 14)
  expect(alone).toBeGreaterThan((await firstWidth(page)) + 1)
})

cases("an entry's card never passes a deck card's height", {}, async ({ join, voters, role }) => {
  const { page } = await fill(join, voters, role, 1)
  const read = await readBoxes(page, { card: participantEntries(page).first().getByRole('img') })
  expect(read.boxes.card.height).toBeLessThanOrEqual(5.5 * read.rem + 0.5)
})

// Records every uncaught error from before the page's first script.
const heardErrors = () => {
  window.heardErrors = []
  window.addEventListener('error', event => window.heardErrors.push(event.message))
}

cases(
  'a room of 0 voters is fitted',
  { roles: ['Facilitator'] },
  async ({ join, role }) => {
    // A throw in the first fit, the observer's first callback, comes before join returns.
    const { page } = await join('Alice', { role, initScript: heardErrors })
    await expect(table(page).getByRole('heading', { name: 'Voters · 0' })).toBeVisible()
    await readBoxes(page, { table: table(page) })
    await expect(inRoom(page)).toBeVisible()
    expect(await page.evaluate(() => window.heardErrors)).toEqual([])
  }
)

// Its text and tally stay with 'a Show in a room where nobody voted renders no summary'.
cases(
  'nobody voted: the slot keeps its height through a reveal',
  {},
  async ({ join, voters, role }) => {
    const { page } = await fill(join, voters, role, 14)
    const read = () => readBoxes(page, { slot: roundSlot(page) })
    const before = await read()
    await page.getByRole('button', { name: 'Show votes' }).click()
    await expect(phaseWord(page)).toHaveText('Revealed')
    await expect(roundSlot(page)).toContainText('Nobody voted')
    const after = await read()
    expect(moved(before.boxes, after.boxes, ['height'])).toEqual([])
  }
)

cases(
  'nothing moves between a room of 2 and a room of 14',
  {},
  async ({ join, voters, role }) => {
    const { page } = await fill(join, voters, role, 2)
    const watched = {
      header: page.getByRole('banner'),
      issue: issueText(page),
      bar: roundBar(page),
      slot: roundSlot(page)
    }
    const two = (await readBoxes(page, watched)).boxes
    await grow(page, voters, role, 2, 14)
    const fourteen = (await readBoxes(page, watched)).boxes
    expect(moved(two, fourteen)).toEqual([])
  }
)

cases(
  'the phase line keeps its box through a reveal, a Re-vote and a vote',
  {},
  async ({ join, voters, role }) => {
    const { page, joined } = await fill(join, voters, role, 14)
    const read = async () => (await readBoxes(page, { phase: phaseLine(page) })).boxes
    await voteAllButOne(page, role, joined)
    const before = await read()
    await voteLast(page, role, joined)
    // Next issue joins the bar once revealed and narrows the phase line, so its width may change.
    expect(moved(before, await read(), ['x', 'y', 'height']), 'revealed').toEqual([])
    await page.getByRole('button', { name: 'Re-vote' }).click()
    await expect(phaseWord(page)).toHaveText('Voting')
    expect(moved(before, await read()), 'after Re-vote').toEqual([])
    await joined[0].vote(ESTIMATIONS[0])
    await expect(votedMark(table(page))).toHaveCount(1)
    expect(moved(before, await read()), 'after a vote').toEqual([])
  }
)

// On the real clock, since a fake one stops readBoxes' frames; the hint is read around the boxes.
cases(
  'a copy moves and covers nothing in the header or the round',
  {},
  async ({ join, voters, role, room }) => {
    const { page } = await fill(join, voters, role, 1)
    await expect(copyHint(page)).toHaveText('')
    await markRegion(copyHint(page))
    const copy = page.getByRole('button', { name: 'Copy link' })
    const named = {
      id: page.getByRole('heading', { name: room, exact: true }),
      copy,
      switch: switchTo(page, role === 'Voter' ? 'facilitator' : 'voter'),
      leave: page.getByRole('link', { name: 'Leave' }),
      phase: phaseLine(page),
      bar: roundBar(page),
      slot: roundSlot(page)
    }
    const before = (await readBoxes(page, named)).boxes
    await copy.click()
    await expect(copyHint(page)).toHaveText('Link copied')
    const { hint, ...after } = (await readBoxes(page, { ...named, hint: copyHint(page) })).boxes
    await expect(copyHint(page)).toHaveText('Link copied')
    expect(moved(before, after)).toEqual([])
    const covered = Object.keys(after).filter(name => overlap(hint, after[name]))
    expect(covered, JSON.stringify({ hint, ...after })).toEqual([])
    await expectLiveRegion(copyHint(page))
  }
)

// Two names that wrap, which the rows' balance moves into different rows at this height.
const WRAPPING = ['Bruno', 'Camille', 'Damien', 'Elodie', 'Fabien', 'Jean-Baptiste Delacroix',
  'Julien', 'Laura', 'Lucas', 'Marie-Christine Lefebvre', 'Nicolas', 'Pauline', 'Thomas']

cases(
  'two wrapping names in different rows keep every entry in view',
  { viewports: [{ width: 1280, height: 1000 }] },
  async ({ join, voters, role, viewport }) => {
    const { page } = await join('Alice', { role })
    // Agnes takes Alice's place in the table on the facilitator's page.
    await voters(role === 'Voter' ? WRAPPING : ['Agnes', ...WRAPPING])
    await expect(participantEntries(page)).toHaveCount(14)
    const inView = async () => {
      const read = await readBoxes(page, {
        table: table(page),
        jean: participantEntry(page, 'Jean-Baptiste'),
        marie: participantEntry(page, 'Marie-Christine'),
        ...entries(page, 14)
      })
      expect(read.boxes.jean.y, 'the wrapping names share a row').not.toBe(read.boxes.marie.y)
      expectInView(read, viewport, Object.keys(entries(page, 14)), true)
    }
    await inView()
    // The faces replace the marks, and the table is fitted again.
    await page.getByRole('button', { name: 'Show votes' }).click()
    await expect(phaseWord(page)).toHaveText('Revealed')
    await inView()
  }
)

// The journeys' protocol voters: NAMES without Bob, who facilitates.
const OTHERS = NAMES.filter(name => name !== 'Bob')

// Alice's voter page and Bob's facilitator page, with count entries in all.
const journeyRoom = async (join, voters, count) => {
  const alice = await join('Alice')
  const bob = await join('Bob', { role: 'Facilitator' })
  const joined = await voters(OTHERS.slice(0, count - 1))
  for (const { page } of [alice, bob]) {
    await expect(participantEntries(page), `a room of ${count}`).toHaveCount(count)
  }
  return { alice, bob, joined }
}

// A reveal where nobody voted, then Re-vote. Alice's slot keeps its height; Bob's grows from the
// progress to the result where bobsSlotGrows, on the phone, and keeps it elsewhere.
const nobodyVoted = async (alice, bob, bobsSlotGrows) => {
  const slots = async () => ({
    alice: (await readBoxes(alice.page, { slot: roundSlot(alice.page) })).boxes.slot,
    bob: (await readBoxes(bob.page, { slot: roundSlot(bob.page) })).boxes.slot
  })
  const voting = await slots()
  await bob.page.getByRole('button', { name: 'Show votes' }).click()
  for (const { page } of [alice, bob]) {
    await expect(phaseWord(page), 'nobody voted: revealed').toHaveText('Revealed')
    await expect(roundSlot(page), 'nobody voted: shown').toContainText('Nobody voted')
  }
  const revealed = await slots()
  const alices = moved({ alice: voting.alice }, revealed, ['height'])
  expect(alices, "nobody voted: Alice's slot's height").toEqual([])
  if (bobsSlotGrows) {
    const grown = `nobody voted: Bob's slot grows from ${voting.bob.height} px`
    expect(revealed.bob.height, grown).toBeGreaterThan(voting.bob.height + 0.5)
  } else {
    const bobs = moved({ bob: voting.bob }, revealed, ['height'])
    expect(bobs, "nobody voted: Bob's slot's height").toEqual([])
  }
  await bob.page.getByRole('button', { name: 'Re-vote' }).click()
  for (const { page } of [alice, bob]) {
    await expect(phaseWord(page), 'nobody voted: voting again').toHaveText('Voting')
  }
}

// The crossing's read at scroll 0: the parts' boxes and the entries' computed scale.
const crossingRead = async page => {
  await expect(participantEntries(page), 'a room of 14').toHaveCount(14)
  await page.evaluate(() => window.scrollTo(0, 0))
  const { boxes } = await readBoxes(page, parts(page))
  const computed = await table(page)
    .getByRole('list')
    .evaluate(list => getComputedStyle(list).getPropertyValue('--s').trim())
  return { boxes, scale: computed }
}

// A protocol voter's name with no space, at the server's cap.
const LONG_NAME = 'W'.repeat(50)

// How far the page scrolls sideways, after the fonts and two frames as readBoxes reads.
const sideways = page =>
  page.evaluate(async () => {
    await document.fonts.ready
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const root = document.documentElement
    return root.scrollWidth - root.clientWidth
  })

test('a roster avatar draws on one line and is clipped at its disc', async ({ join, voters }) => {
  const { page } = await join('Alice')
  await voters(['王 小明', 'Ǆemal Ǳonić'])
  await expect(avatar(page, '王 小明')).toBeVisible()
  await expect(avatar(page, 'Ǆemal Ǳonić')).toBeVisible()
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })

  const lines = await avatar(page, '王 小明').evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size
  })
  expect(lines, '王小 on one line').toBe(1)

  const cut = await avatar(page, 'Ǆemal Ǳonić').evaluate(el => {
    const d = el.getBoundingClientRect()
    // Just outside the disc, where overflowing text would be the hit without a clip; a range ignores clipping.
    const hit = document.elementFromPoint(d.right + 2, d.top + d.height / 2)
    const range = document.createRange()
    range.selectNodeContents(el)
    const overflows = range.getBoundingClientRect().right > d.right + 2
    return { inView: hit !== null, self: hit === el, overflows }
  })
  expect(cut, 'ǄǱ overflows and is cut at the circle').toEqual({
    inView: true,
    self: false,
    overflows: true
  })
})

test.describe('the narrow layouts', () => {
  test.skip(({ browserName }) => browserName !== 'chromium')

  test.describe(() => {
    const viewport = { width: 860, height: 600 }
    test.use({ viewport })

    // The stops run as 1, 5, 2, 3, 4 and 6, so stop 5 reveals the fresh round.
    test('the middle layout, 860 by 600, on both pages', async ({ join, voters }) => {
      const { alice, bob, joined } = await journeyRoom(join, voters, 2)
      const pages = [alice.page, bob.page]
      await setTwoLines(alice.page, TWO_LINES_MIDDLE)
      await expect(issueText(bob.page), "Bob's issue").toHaveText(TWO_LINES_MIDDLE)

      // Stop 1
      const watched = page => ({
        header: page.getByRole('banner'),
        issue: issueText(page),
        bar: roundBar(page),
        slot: roundSlot(page)
      })
      const two = []
      for (const page of pages) two.push((await readBoxes(page, watched(page))).boxes)
      joined.push(...(await voters(OTHERS.slice(1))))
      for (const [i, page] of pages.entries()) {
        await expect(participantEntries(page), 'a room of 14').toHaveCount(14)
        const fourteen = (await readBoxes(page, watched(page))).boxes
        expect(moved(two[i], fourteen), 'nothing moves from 2 to 14').toEqual([])
      }

      await nobodyVoted(alice, bob, false)

      // Stop 2: 13 distinct values, the last protocol voter's missing so the round stays open.
      await vote(alice.page, ESTIMATIONS[12])
      await Promise.all(joined.slice(0, 12).map((voter, i) => voter.vote(ESTIMATIONS[i])))
      await expect(votedMark(table(bob.page)), '13 votes').toHaveCount(13)
      const cards = Object.fromEntries(
        ESTIMATIONS.map((_, i) => [`card ${i}`, deck(alice.page).getByRole('button').nth(i)])
      )
      for (const page of pages) {
        const voter = page === alice.page
        const read = await readBoxes(page, { ...parts(page), ...(voter && cards) })
        expect(read.scrolls, 'no scroll while voting').toBe(0)
        expectInView(read, viewport, Object.keys(parts(page)))
        if (voter) {
          const out = Object.keys(cards).filter(name => !within(read.boxes[name], read.boxes.slot))
          expect(out, `the deck within the slot, ${JSON.stringify(read.boxes)}`).toEqual([])
        }
      }

      // Stop 3
      await bob.page.getByRole('button', { name: 'Show votes' }).click()
      for (const page of pages) {
        await expect(tallyEntries(page), 'the tally of 13').toHaveCount(13)
        const read = await readBoxes(page, parts(page))
        expect(read.scrolls, 'no scroll once revealed').toBe(0)
        const show = page.getByRole('button', { name: 'Show votes' })
        await expect(show, 'no Show votes once revealed').toHaveCount(0)
      }

      // Stop 4: each row, whether it holds a facilitator.
      for (const page of pages) {
        const rows = page.getByRole('complementary', { name: 'Participants' }).getByRole('listitem')
        await expect(rows, 'the roster').toHaveCount(15)
        const flags = []
        for (const row of await rows.all()) {
          flags.push((await row.getByTestId('facilitator').count()) > 0)
        }
        const last = [...Array(14).fill(false), true]
        expect(flags, 'the facilitators after every voter').toEqual(last)
      }

      // Stop 6, revealed
      await setIssue(alice.page, LONG)
      await expect(issueText(bob.page), "Bob's issue").toHaveText(LONG)
      for (const page of pages) await scrollsAndCutsNothing(page, viewport)
    })
  })

  test.describe(() => {
    test.use({ viewport: { width: 392, height: 800 } })

    test('the phone layout, 392 by 800, on both pages, then a crossing', async ({
      join,
      voters
    }) => {
      const { alice, bob } = await journeyRoom(join, voters, 14)
      const pages = [alice.page, bob.page]
      await setIssue(alice.page, TWO_LINES_MIDDLE)
      await expect(issueText(bob.page), "Bob's issue").toHaveText(TWO_LINES_MIDDLE)

      // Stop 1
      for (const page of pages) {
        await page.evaluate(() => window.scrollTo(0, 0))
        const { line, last } = (
          await readBoxes(page, {
            line: table(page).getByText('Facilitators: Bob'),
            last: participantEntries(page).nth(13)
          })
        ).boxes
        const after = last.y + last.height - 0.5
        expect(line.y, 'the facilitators after the voters').toBeGreaterThanOrEqual(after)
      }

      await nobodyVoted(alice, bob, true)

      // Stop 3: each size read, reloaded, which keeps the size, and read again.
      const page = alice.page
      for (const width of [860, 1280, 860, 392]) {
        await page.setViewportSize({ width, height: 800 })
        const before = await crossingRead(page)
        await page.reload()
        await expect(inRoom(page), `back in the room at ${width}`).toBeVisible()
        const after = await crossingRead(page)
        expect(moved(before.boxes, after.boxes), `the boxes at ${width}`).toEqual([])
        expect(after.scale, `the scale at ${width}`).toBe(before.scale)
        if (width === 1280) {
          // The fit follows the table, not the window: an issue change resizes the table alone.
          await setIssue(page, LONG)
          await expect(issueText(bob.page), "Bob's issue").toHaveText(LONG)
          const changed = await crossingRead(page)
          await page.reload()
          await expect(inRoom(page), 'back in the room, an issue change at 1280').toBeVisible()
          const fresh = await crossingRead(page)
          expect(fresh.scale, 'premise: LONG refits at 1280').not.toBe(after.scale)
          const named = 'an issue change at 1280'
          expect(moved(changed.boxes, fresh.boxes), `the boxes, ${named}`).toEqual([])
          expect(fresh.scale, `the scale, ${named}`).toBe(changed.scale)
          await setIssue(page, TWO_LINES_MIDDLE)
          await expect(issueText(bob.page), "Bob's issue").toHaveText(TWO_LINES_MIDDLE)
        }
      }
    })
  })

  for (const viewport of [
    { width: 320, height: 640 },
    { width: 640, height: 300 }
  ]) {
    test.describe(() => {
      test.use({ viewport })
      const size = `${viewport.width} by ${viewport.height}`

      test(`no page scrolls sideways, ${size}`, async ({ join, voters, room }) => {
        const alice = await join('Alice')
        const bob = await join('Bob', { role: 'Facilitator' })
        await voters([LONG_NAME])
        await setIssue(alice.page, TWO_LINES_MIDDLE)
        const pages = [alice.page, bob.page]
        // App.tsx reads both banners' flags on load, so no restart is needed.
        for (const page of pages) {
          await page.goto(`/${room}?moved=1&restarted=1`)
          await expect(inRoom(page), `back in the room, ${size}`).toBeVisible()
          await expect(movedBanner(page), `the moved banner, ${size}`).toBeVisible()
          await expect(restartNotice(page), `the restart notice, ${size}`).toBeVisible()
          await expect(issueText(page), `the two-line issue, ${size}`).toHaveText(TWO_LINES_MIDDLE)
          const name = participantEntry(page, LONG_NAME)
          await expect(name, `the long name uncapped, ${size}`).toBeVisible()
        }

        for (const page of pages) {
          const over = await sideways(page)
          expect(over, `no sideways scroll while voting, ${size}`).toBeLessThanOrEqual(0)
        }
        await expectFits(bob.page)
        await vote(alice.page, '13')
        await bob.page.getByRole('button', { name: 'Show votes' }).click()
        for (const page of pages) {
          await expect(phaseWord(page), `revealed, ${size}`).toHaveText('Revealed')
          const over = await sideways(page)
          expect(over, `no sideways scroll once revealed, ${size}`).toBeLessThanOrEqual(0)
        }

        if (viewport.width !== 320) return
        // The copy, on Alice's page; the hint's text is read through a Range, its box the cell's.
        const page = alice.page
        const id = page.getByRole('heading', { name: room, exact: true })
        await expect(id, 'the room id before the copy').toBeVisible()
        const copy = page.getByRole('button', { name: 'Copy link' })
        const menu = page.getByRole('button', { name: 'Menu' })
        const qr = page.getByRole('button', { name: 'QR code' })
        const named = { header: page.getByRole('banner'), issue: issueText(page), copy, qr, menu }
        const before = (await readBoxes(page, named)).boxes
        await copy.click()
        await expect(copyHint(page), 'the hint after the copy').toHaveText('Link copied')
        await expect(id, 'the room id hidden under the hint').toBeHidden()
        const after = (await readBoxes(page, named)).boxes
        const text = await copyHint(page).evaluate(hint => {
          const range = document.createRange()
          range.selectNodeContents(hint)
          const { x, y, width, height } = range.getBoundingClientRect()
          return { x, y, width, height }
        })
        await expect(copyHint(page), 'the hint through the reads').toHaveText('Link copied')
        const kept = 'the header, the issue, Copy link, QR code and the menu keep their boxes'
        expect(moved(before, after), kept).toEqual([])
        const covered = ['copy', 'qr', 'menu'].filter(name => overlap(text, after[name]))
        const boxes = JSON.stringify({ text, ...after })
        expect(covered, `the hint covers neither Copy link, QR code nor the menu, ${boxes}`).toEqual([])

        // Left cut: a restore could reload onto ?restarted=1, and cleanStub restores at teardown.
        await alice.cut()
        await expect(connectionLost(page), 'the lost banner').toBeVisible()
        const shown = (await readBoxes(page, {
          header: page.getByRole('banner'), region: messages(page), issue: issuePanel(page),
          lost: connectionLost(page), old: movedBanner(page), back: restartNotice(page)
        })).boxes
        const { header, region, issue, lost, old, back } = shown
        const order = lost.y < old.y && old.y < back.y
        expect(order, 'the panels read lost, moved, restarted').toBe(true)
        const below = header.y + header.height - 0.5
        expect(region.y, 'the region below the header').toBeGreaterThanOrEqual(below)
        const bottom = region.y + region.height
        expect(bottom, 'the region above the issue panel').toBeLessThanOrEqual(issue.y + 0.5)
        const edges = { lost: issue, old: issue, back: issue }
        const sides = moved(edges, { lost, old, back }, ['x', 'width'])
        expect(sides, "each panel on the issue panel's edges").toEqual([])
        const over = await sideways(page)
        expect(over, 'no sideways scroll with all three shown').toBeLessThanOrEqual(0)
      })
    })
  }

  test.describe(() => {
    test.use({ viewport: { width: 320, height: 640 } })

    test('the lobby scrolls no page sideways, 320 by 640', async ({ visitor }) => {
      const page = await visitor({ roomId: LONGEST_ID, name: 'Alice' })
      await page.goto('/')
      await page.getByRole('link', { name: 'Join', exact: true }).click()
      await expect(roomIdInput(page), 'the Join tab').toBeVisible()
      const row = page.getByRole('link', { name: `${LONGEST_ID} Rejoin as Alice`, exact: true })
      await expect(row, 'the rejoin row, named in visible order').toBeVisible()
      expect(await sideways(page), 'no sideways scroll').toBeLessThanOrEqual(0)
      // Against the body: page.css's scrollbar gutter narrows it in Chromium (R8).
      const gaps = await nameInput(page).evaluate(field => {
        const { left, right } = field.getBoundingClientRect()
        return [left, document.body.clientWidth - right]
      })
      expect(Math.abs(gaps[0] - gaps[1]), `the column centred, ${gaps}`).toBeLessThan(1)
    })
  })
})

test.describe(() => {
  test.use({ viewport: { width: 320, height: 600 } })

  const lineCount = el => {
    // Text nodes only: a range over the button would also count its icon's box.
    const range = document.createRange()
    const tops = new Set()
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue
      range.selectNodeContents(node)
      for (const rect of range.getClientRects()) tops.add(Math.round(rect.top))
    }
    return tops.size
  }

  // Sets the viewport so the .room-page container is `target` px wide, the gutter read once.
  const containerAt = async (page, target) => {
    const width = () => inRoom(page).evaluate(el => el.getBoundingClientRect().width)
    const gutter = page.viewportSize().width - (await width())
    await page.setViewportSize({ width: target + gutter, height: 600 })
    expect(await width(), `the container at ${target}`).toBe(target)
  }

  test('once revealed, each round bar button holds one line, 320 by 600', async ({ join }) => {
    const { page } = await join('Alice')
    await page.getByRole('button', { name: 'Show votes' }).click()
    await expect(nextButton(page)).not.toHaveAttribute('aria-disabled')
    const buttons = roundBar(page).getByRole('button')
    const check = async (label, word) => {
      await page.evaluate(() => document.fonts.ready)
      const counts = await buttons.evaluateAll(
        (els, source) => els.map(el => new Function(`return (${source})`)()(el)),
        lineCount.toString()
      )
      expect(counts.length, `${label}: the buttons`).toBeGreaterThan(1)
      // An icon-only button (Clear on the phone) has no text, so no line.
      expect(Math.max(...counts), `${label}: at most one line each, ${counts}`).toBe(1)
      if (word) await expect(nextButton(page), label).toHaveText(word, { useInnerText: true })
    }
    // The scrollbar takes its share of the 320 px viewport.
    const first = await inRoom(page).evaluate(el => el.getBoundingClientRect().width)
    expect(first, 'the container at a 320 px viewport').toBeGreaterThan(300)
    expect(first).toBeLessThanOrEqual(320)
    await check('320', 'Next')
    const rem = 16
    await containerAt(page, 51.75 * rem - 1)
    await check('51.75 rem minus 1 px', 'Next')
    await containerAt(page, 51.75 * rem)
    await check('51.75 rem', 'Next issue')
    await containerAt(page, 65.75 * rem)
    await check('65.75 rem', 'Next issue')
  })

  // The round history plan's ruling 14: the toggle's target reaches into the panel's padding, not the line.
  test("the phone panel's label line keeps the label's height with the toggle", async ({ join, room }) => {
    const { page } = await join('Alice')
    await recordRounds(page, room, 1, ['PP-2', 'PP-3'])
    await expect(historyToggle(page)).toHaveText('Show more')
    const heading = historyPanel(page).getByRole('heading')
    const check = async at => {
      for (const expanded of ['false', 'true']) {
        await expect(historyToggle(page)).toHaveAttribute('aria-expanded', expanded)
        const state = `${at}, ${expanded === 'true' ? 'opened' : 'closed'}`
        const read = await readBoxes(page, { line: heading.locator('..'), label: heading, toggle: historyToggle(page) })
        const { line, label, toggle } = read.boxes
        expect(read.rem, `${state}: the root's size`).toBe(16)
        expect(Math.abs(line.height - label.height), `${state}: the line's height`).toBeLessThanOrEqual(0.5)
        expect(toggle.width, `${state}: the toggle's width`).toBeGreaterThanOrEqual(44)
        expect(toggle.height, `${state}: the toggle's height`).toBeGreaterThanOrEqual(44)
        await historyToggle(page).click()
      }
      await expect(historyToggle(page)).toHaveAttribute('aria-expanded', 'false')
    }
    await check('320')
    await containerAt(page, 51.75 * 16 - 1)
    await check('51.75 rem minus 1 px')
  })

  // Review Focus 3 of the round history amendment plan: the outcome capped, the issue keeping half the row.
  test('the history list does not scroll sideways', async ({ join, room }) => {
    const { page } = await join('Alice')
    await page.setViewportSize(floor)
    await setIssue(page, 'https://acme.atlassian.net/jira/software/projects/PP/boards/3?selectedIssue=PP-77')
    const wide = { type: 'Estimate', value: 'W'.repeat(16) }
    await recordRounds(page, room, 1, ['PP-2', 'PP-3'], [{ type: 'Estimate', value: '3' }, wide])
    await expect(historyRows(page)).toHaveCount(2)
    const list = historyList(page)
    const sideways = async label => {
      const read = await list.evaluate(async el => {
        await document.fonts.ready
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        return { scroll: el.scrollWidth, client: el.clientWidth }
      })
      expect(read.scroll, `${label}: the list scrolls sideways`).toBeLessThanOrEqual(read.client)
    }
    // Round history decision 6: the list's end meets the inside of the panel's border, its gutter in the padding.
    const end = async label => {
      const gap = await list.evaluate(el => {
        const panel = el.closest('section')
        const inside = panel.getBoundingClientRect().right - parseFloat(getComputedStyle(panel).borderRightWidth)
        return inside - el.getBoundingClientRect().right
      })
      expect(Math.abs(gap), `${label}: the list's end from the panel's border`).toBeLessThanOrEqual(0.5)
    }
    await sideways('1280 by 600')
    await end('1280 by 600')

    await page.setViewportSize({ width: 320, height: 600 })
    await expect(historyRows(page)).toHaveText([`PP-2 ${wide.value}`])
    await sideways('320, closed')
    const share = await historyRows(page).evaluate(li => {
      const style = getComputedStyle(li)
      const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      return li.firstElementChild.getBoundingClientRect().width / (li.getBoundingClientRect().width - pad)
    })
    expect(share, "the issue's share of the row").toBeGreaterThanOrEqual(0.5)

    await historyToggle(page).click()
    await expect(historyRows(page)).toHaveCount(2)
    await sideways('320, opened')
    await end('320, opened')
  })
})

test.describe(() => {
  test.use({ viewport: { width: 320, height: 640 } })

  test('a legend with a one-segment link wider than the dialog wraps within it, 320 by 640', async ({ join }) => {
    const { page } = await join('Alice')
    const link = `https://example.com/${'a'.repeat(120)}`
    await setIssue(page, link)
    await page.getByRole('button', { name: 'Show votes' }).click()
    await expect(nextButton(page)).not.toHaveAttribute('aria-disabled')
    await nextButton(page).click()
    await expect(estimateRow(page)).toHaveAccessibleName(`Estimate for ${link}`)
    // Chromium scrolls the dialog to its focused part, which can take the legend above its top.
    await nextDialog(page).evaluate(dialog => (dialog.scrollTop = 0))
    const legend = estimateRow(page).locator('legend')
    const read = await readBoxes(page, { dialog: nextDialog(page), legend })
    expect(within(read.boxes.legend, read.boxes.dialog), JSON.stringify(read.boxes)).toBe(true)
    const sideways = await nextDialog(page).evaluate(el => el.scrollWidth - el.clientWidth)
    expect(sideways, 'the dialog scrolls sideways').toBeLessThanOrEqual(0)

    // A lifted chip keeps --space-2 clear above it, as touching was the defect.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const chips = estimateRow(page).locator('.next-chip')
    const names = await chips.allTextContents()
    const tops = await chips.evaluateAll(els => els.map(el => el.getBoundingClientRect().top))
    const second = tops.findIndex(top => top > tops[0] + 0.5)
    expect(second, 'the chips wrap onto a second line').toBeGreaterThan(0)
    const space = 0.5 * read.rem
    await checkEstimate(page, names[0])
    const first = await readBoxes(page, { legend, chip: chips.first() })
    const underLegend = first.boxes.chip.y - (first.boxes.legend.y + first.boxes.legend.height)
    expect(underLegend, 'the lifted first-line chip under the legend').toBeGreaterThanOrEqual(space - 0.5)
    await checkEstimate(page, names[second])
    const lifted = await readBoxes(page, { chip: chips.nth(second) })
    const bottoms = await chips.evaluateAll(els => els.map(el => el.getBoundingClientRect().bottom))
    const lineOne = Math.max(...bottoms.slice(0, second))
    const underLine = lifted.boxes.chip.y - lineOne
    expect(underLine, 'the lifted second-line chip under the first line').toBeGreaterThanOrEqual(space - 0.5)
  })
})

for (const viewport of [{ width: 1280, height: 800 }, { width: 392, height: 800 }, { width: 320, height: 800 }]) {
  test.describe(() => {
    test.use({ viewport })

    // The dialog one-column note's width; a fixed probe on the body resolves 100% against the viewport, as the modal.
    test(`the dialog takes the spec's width, ${viewport.width} by ${viewport.height}`, async ({ join }) => {
      const { page } = await join('Alice')
      await page.getByRole('button', { name: 'Show votes' }).click()
      await expect(nextButton(page)).not.toHaveAttribute('aria-disabled')
      await nextButton(page).click()
      await expect(nextDialog(page)).toBeVisible()
      const formula = await page.evaluate(() => {
        const probe = document.createElement('div')
        probe.style.cssText = 'position: fixed; width: min(44rem, 100% - 2 * var(--space-4))'
        document.body.append(probe)
        const { width } = probe.getBoundingClientRect()
        probe.remove()
        return width
      })
      const { width } = await nextDialog(page).boundingBox()
      expect(Math.abs(width - formula), `the dialog ${width} px, the formula ${formula} px`).toBeLessThanOrEqual(0.5)
    })
  })
}

test.describe(() => {
  test.use({ viewport: { width: 1280, height: 800 } })

  // The dialog one-column note: a 57-character link keeps one line, the buttons under the field.
  test('a long link fits the dialog\'s field on one line, the buttons under it, 1280 by 800', async ({ join }) => {
    const { page } = await join('Alice')
    await setIssue(page, 'https://example-internal.atlassian.net/browse/PROJE-25123')
    await page.getByRole('button', { name: 'Show votes' }).click()
    await expect(nextButton(page)).not.toHaveAttribute('aria-disabled')
    await nextButton(page).click()
    const field = nextDialog(page).getByRole('textbox', { name: 'Next issue' })
    await expect(field).toHaveValue('https://example-internal.atlassian.net/browse/PROJE-25123')
    const target = await page.evaluate(() => {
      const probe = document.createElement('div')
      probe.style.cssText = 'position: fixed; height: var(--target-min)'
      document.body.append(probe)
      const { height } = probe.getBoundingClientRect()
      probe.remove()
      return height
    })
    const box = await field.boundingBox()
    expect(Math.abs(box.height - target), `the field ${box.height} px high, one line ${target} px`).toBeLessThanOrEqual(0.5)
    const button = await nextDialog(page).getByRole('button', { name: 'Next issue' }).boundingBox()
    expect(button.y, 'Next issue under the field').toBeGreaterThanOrEqual(box.y + box.height)
  })
})

test.describe(() => {
  test.use({ viewport: floor })

  // Review Focus 4 of the round history plan: the roster scrolls inside the sidebar, nothing past the page.
  test('a full history and a full roster share the sidebar at the floor', async ({ join, voters, room }) => {
    const { page } = await fill(join, voters, 'Voter', 14)
    await recordRounds(page, room, 1, ['PP-2', 'PP-3', 'PP-4', 'PP-5', 'PP-6', 'PP-7'])
    await expect(historyRows(page)).toHaveCount(6)
    const roster = page.getByRole('complementary', { name: 'Participants' })
    const list = historyPanel(page).getByRole('list')
    const read = await readBoxes(page, { roster, sidebar: roster.locator('..'), list })
    const { boxes } = read
    expect(read.scrolls, 'the page scrolls').toBe(0)
    const overflows = await roster.evaluate(el => el.scrollHeight > el.clientHeight)
    expect(overflows, 'the roster scrolls').toBe(true)
    const foot = boxes.sidebar.y + boxes.sidebar.height + 0.5
    expect(boxes.roster.y + boxes.roster.height, "the roster's foot within the sidebar").toBeLessThanOrEqual(foot)
    const row = 1.75 * read.rem
    const tall = Math.abs(boxes.list.height - 5 * row)
    expect(tall, `the list ${boxes.list.height} px, 5 rows`).toBeLessThanOrEqual(0.5)
  })
})

// 640 by 300 is the laptop at 200%.
for (const viewport of [{ width: 320, height: 640 }, { width: 640, height: 300 }]) {
  test.describe(() => {
    test.use({ viewport })

    test(`a long issue and a failed move, the dialog stays in view and a wheel reaches Next issue, ${viewport.width} by ${viewport.height}`, async ({
      join,
      room
    }) => {
      const { page } = await join('Alice')
      await setIssue(page, ISSUE_240)
      await page.getByRole('button', { name: 'Show votes' }).click()
      await expect(nextButton(page)).not.toHaveAttribute('aria-disabled')
      await page.route(nextIssueUrl(room), route => route.abort())
      await nextButton(page).click()
      // Nobody voted, so nothing is checked and Enter would only ask for a choice.
      await checkEstimate(page, 'Skip')
      await nextSubmit(page).click()
      await expect(nextStatus(page)).toHaveText('Could not move on to the next issue')
      const { boxes } = await readBoxes(page, { dialog: nextDialog(page) })
      const { x, y, width, height } = boxes.dialog
      expect(x, 'the dialog within the viewport').toBeGreaterThanOrEqual(0)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(x + width).toBeLessThanOrEqual(viewport.width + 0.5)
      expect(y + height).toBeLessThanOrEqual(viewport.height + 0.5)
      // A wheel, not scrollIntoViewIfNeeded, which also scrolls an overflow: hidden box.
      await nextDialog(page).evaluate(dialog => (dialog.scrollTop = 0))
      await nextDialog(page).hover()
      await page.mouse.wheel(0, 400)
      const reached = async () => {
        const [dialog, button] = await Promise.all([nextDialog(page).boundingBox(), nextSubmit(page).boundingBox()])
        return button.y >= dialog.y - 0.5 && button.y + button.height <= dialog.y + dialog.height + 0.5
      }
      await expect.poll(reached, "Next issue within the dialog's box").toBe(true)
    })
  })
}

test.describe("the lobby's banners", () => {
  test.use({ viewport: { width: 320, height: 640 } })

  test("the lobby's banners sit in the column above the panel, 320 by 640", async ({
    visitor,
    room
  }) => {
    const page = await visitor()
    await page.goto(`/${room}?moved=1&restarted=1`)
    await expect(movedBanner(page), 'the moved notice').toBeVisible()
    await expect(restartNotice(page), 'the restart notice').toBeVisible()
    const { region, panel, old, back } = (await readBoxes(page, {
      region: messages(page), panel: lobbyPanel(page),
      old: movedBanner(page), back: restartNotice(page)
    })).boxes
    const bottom = region.y + region.height
    expect(bottom, 'the region above the panel').toBeLessThanOrEqual(panel.y + 0.5)
    const sides = moved({ old: panel, back: panel }, { old, back }, ['x', 'width'])
    expect(sides, "each notice on the panel's edges").toEqual([])
  })
})

test.describe('the editing view', () => {
  test.skip(({ browserName }) => browserName !== 'chromium')
  test.use({ viewport: comfort })

  test("a long issue shows whole while edited, 1280 by 680, on the voter's page", async ({
    join
  }) => {
    const { page } = await join('Alice')
    await issueEdit(page).click()
    await issueBox(page).fill(ISSUE_240)
    const read = await issueBox(page).evaluate(async field => {
      await document.fonts.ready
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const line = parseFloat(getComputedStyle(field).lineHeight)
      return { client: field.clientHeight, scroll: field.scrollHeight, line }
    })
    expect(read.client).toBeGreaterThanOrEqual(3 * read.line)
    expect(read.scroll - read.client).toBeLessThanOrEqual(1)
  })
})
