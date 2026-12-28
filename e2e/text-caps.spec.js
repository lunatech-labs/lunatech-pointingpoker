import {
  test,
  expect,
  inRoom,
  issueBox,
  issueEdit,
  issueSave,
  issueText,
  nextButton,
  nextDialog,
  nextField,
  participantEntry,
  roundBar,
  vote,
  votedMark
} from './fixtures.js'

const NAME_CAP = 50
const ISSUE_CAP = 1000

// The text caps change note: each field keeps the cap of a longer entry, and the server takes it.
test('the name and issue fields stop at the caps, and the server takes what they keep', async ({
  join
}) => {
  const alice = await join('N'.repeat(NAME_CAP + 1))
  const page = alice.page
  await expect(participantEntry(page, 'N'.repeat(NAME_CAP))).toBeVisible()

  await issueEdit(page).click()
  await issueBox(page).fill('i'.repeat(ISSUE_CAP + 1))
  await expect(issueBox(page)).toHaveValue('i'.repeat(ISSUE_CAP))
  await issueSave(page).click()
  await expect(issueText(page)).toHaveText('i'.repeat(ISSUE_CAP))

  const bob = await join('Bob')
  await vote(bob.page, '5')
  await expect(votedMark(participantEntry(page, 'Bob'))).toHaveCount(1)
  await roundBar(page).getByRole('button', { name: 'Show votes' }).click()
  await expect(nextButton(page)).not.toHaveAttribute('aria-disabled')
  await nextButton(page).click()
  await nextField(page).fill('j'.repeat(ISSUE_CAP + 1))
  await expect(nextField(page)).toHaveValue('j'.repeat(ISSUE_CAP))
  await page.keyboard.press('Enter')
  await expect(nextDialog(page)).toBeHidden()
  await expect(issueText(page)).toHaveText('j'.repeat(ISSUE_CAP))
})

// maxLength cuts only what is typed, so the app cuts a name stored before the cap.
test('a stored name over the cap is cut, where the room path joins and a mistyped one offers', async ({
  visitor,
  room
}) => {
  const page = await visitor({ name: 'N'.repeat(NAME_CAP + 1), defaultRole: 'Voter' })
  // The mistyped path first: a join stores the cut name back.
  await page.goto('/brave-golden-oter')
  const offer = `brave-golden-otter Join as ${'N'.repeat(NAME_CAP)}`
  await expect(page.getByRole('link', { name: offer, exact: true })).toBeVisible()
  await page.goto(`/${room}`)
  await expect(inRoom(page)).toBeVisible()
  await expect(participantEntry(page, 'N'.repeat(NAME_CAP))).toBeVisible()
})
