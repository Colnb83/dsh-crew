// The rule loop, without DSH, a model, or a CLI. Run with: node test/playbook.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PLAYBOOK_CHARS, adopt, playbookBlock, playbookView, propose, reject } from '../lib/playbook/index.js'

const stateDir = mkdtempSync(join(tmpdir(), 'crew-rules-'))
const edit = (op, id, text, title) => ({ op, id, text, title })
let passed = 0
const check = (name, fn) => {
  try { fn(); passed++; console.log(`ok   ${name}`) }
  catch (error) { console.log(`FAIL ${name}\n     ${error.message}`); process.exitCode = 1 }
}

check('a new agent has no rules and costs nothing in its prompt', () => {
  assert.equal(playbookBlock(stateDir, 'Builder'), '')
  assert.equal(playbookView(stateDir, 'Builder').sections.length, 0)
})

check('a proposal waits, and changes nothing yet', () => {
  const made = propose(stateDir, 'Builder', { summary: 'kept rewriting the whole file', edits: [edit('add', 'small-diffs', 'Change only what the task asks for. Leave the rest of the file alone.')] })
  assert.equal(made.waiting, 1)
  assert.equal(playbookBlock(stateDir, 'Builder'), '', 'nothing is live before the owner adopts it')
})

check('adopting puts the rule at the top of every run, once', () => {
  const view = playbookView(stateDir, 'Builder')
  adopt(stateDir, 'Builder', view.proposals[0].id, { lesson: 'he said stop rewriting the file' })
  const block = playbookBlock(stateDir, 'Builder')
  assert.match(block, /small-diffs|Change only what the task asks for/)
  assert.equal((block.match(/Change only what the task asks for/g) ?? []).length, 1)
  assert.equal(playbookView(stateDir, 'Builder').proposalCount, 0)
})

check('a second rule adds to the first instead of replacing it', () => {
  const made = propose(stateDir, 'Builder', { summary: 'ran the tests himself', edits: [edit('add', 'no-self-test', 'Never run the tests or claim a pass. The owner tests.')] })
  adopt(stateDir, 'Builder', made.version)
  const block = playbookBlock(stateDir, 'Builder')
  assert.match(block, /Change only what the task asks for/)
  assert.match(block, /Never run the tests/)
})

check('a rule can be tightened by id', () => {
  const made = propose(stateDir, 'Builder', { summary: 'still too broad', edits: [edit('update', 'small-diffs', 'Change only the lines the task names.')] })
  adopt(stateDir, 'Builder', made.version)
  const block = playbookBlock(stateDir, 'Builder')
  assert.match(block, /Change only the lines the task names/)
  assert.doesNotMatch(block, /Change only what the task asks for/)
})

check('a rule can be removed', () => {
  const made = propose(stateDir, 'Builder', { summary: 'not needed any more', edits: [{ op: 'remove', id: 'no-self-test' }] })
  adopt(stateDir, 'Builder', made.version)
  assert.doesNotMatch(playbookBlock(stateDir, 'Builder'), /Never run the tests/)
})

check('turning a proposal down keeps the lesson and stops offering it', () => {
  const made = propose(stateDir, 'Builder', { summary: 'wanted shorter output', edits: [edit('add', 'short-output', 'Answer in one paragraph.')] })
  assert.equal(playbookView(stateDir, 'Builder').proposalCount, 1)
  reject(stateDir, 'Builder', made.version, 'that rule was about his video script, not about code')
  const view = playbookView(stateDir, 'Builder')
  assert.equal(view.proposalCount, 0, 'a turned-down rule is no longer offered')
  assert.equal(view.lessonCount > 0, true, 'the lesson survives')
  assert.doesNotMatch(playbookBlock(stateDir, 'Builder'), /one paragraph/)
})

check('the same proposal twice does not grow the log', () => {
  const before = playbookView(stateDir, 'Builder').versions
  const first = propose(stateDir, 'Builder', { summary: 'same', edits: [edit('add', 'be-brief', 'Be brief.')] })
  const second = propose(stateDir, 'Builder', { summary: 'same', edits: [edit('add', 'be-brief', 'Be brief.')] })
  assert.equal(first.version, second.version)
  assert.equal(second.created, false)
  assert.equal(playbookView(stateDir, 'Builder').versions, before + 1)
})

check('a rule id that does not exist cannot be updated', () => {
  assert.throws(() => propose(stateDir, 'Builder', { summary: 'x', edits: [edit('update', 'no-such-rule', 'text')] }), /no rule called that/)
})

check('the prompt budget is enforced before anything is written', () => {
  const before = playbookView(stateDir, 'Builder').versions
  const chunk = 'x'.repeat(900)
  const edits = [edit('add', 'bulk-a', chunk), edit('add', 'bulk-b', chunk), edit('add', 'bulk-c', chunk)]
  assert.throws(() => propose(stateDir, 'Builder', { summary: 'too big', edits }), /over the /)
  assert.equal(playbookView(stateDir, 'Builder').versions, before, 'nothing was written')
})

check('rules belong to one agent only', () => {
  assert.equal(playbookBlock(stateDir, 'Rebuilder'), '')
  assert.equal(playbookBlock(stateDir, 'builder'), playbookBlock(stateDir, 'Builder'), 'the name is matched case-insensitively')
})

check('a run that is not on the team cannot have rules', () => {
  assert.throws(() => propose(stateDir, '', { summary: 'x', edits: [edit('add', 'a', 'b')] }), /not on the team/)
})

console.log(`\n${passed} checks passed${process.exitCode ? ' - with failures above' : ''}`)
