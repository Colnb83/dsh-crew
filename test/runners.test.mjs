// Checks the runner table without DSH, a model, or a signed-in CLI: only the argv arithmetic.
// Run with: node test/runners.test.mjs
import assert from 'node:assert/strict'
import { PRESETS, buildArgv, commandFor, normalizeRunner, presetIds, runnerFor, runnerIds } from '../lib/runners.js'

let passed = 0
const check = (name, fn) => {
  try { fn(); passed++; console.log(`ok   ${name}`) }
  catch (error) { console.log(`FAIL ${name}\n     ${error.message}`); process.exitCode = 1 }
}

const claude = PRESETS.claude
const hermes = PRESETS.hermes
const codex = PRESETS.codex

check('the presets changed by this edit are all there', () => {
  for (const id of ['claude', 'kimi', 'grok', 'cursor-agent', 'codex', 'hermes', 'dsh']) assert.ok(presetIds().includes(id), `${id} is missing`)
  assert.equal(runnerFor('zcode'), undefined, 'zcode was removed')
})

check('every preset but dsh passes its task through', () => {
  for (const id of presetIds()) {
    if (id === 'dsh') continue
    assert.ok(PRESETS[id].argv.some(token => token.includes('{prompt}')), `${id} has no {prompt}`)
  }
})

check('claude: model, resume, extra and the stream flags land in order', () => {
  assert.deepEqual(
    commandFor(claude, { prompt: 'TASK', model: 'opus', resume: 's-1', extra: ['--dangerously-skip-permissions'] }),
    ['claude', '-p', 'TASK', '--model', 'opus', '--resume', 's-1', '--dangerously-skip-permissions', '--output-format', 'stream-json', '--verbose'],
  )
})

check('claude: no model and no resume leaves no dangling flags', () => {
  assert.deepEqual(
    commandFor(claude, { prompt: 'TASK' }),
    ['claude', '-p', 'TASK', '--output-format', 'stream-json', '--verbose'],
  )
})

check('a run that passes its own output format keeps it, and ours is not added', () => {
  assert.deepEqual(
    commandFor(claude, { prompt: 'TASK', extra: ['--output-format', 'json'] }),
    ['claude', '-p', 'TASK', '--output-format', 'json'],
  )
})

check('hermes: single-query mode is a subcommand', () => {
  assert.deepEqual(commandFor(hermes, { prompt: 'TASK', model: 'ignored' }), ['hermes', 'chat', '-q', 'TASK'])
})

check('codex: the resume pair drops together when there is nothing to resume', () => {
  assert.deepEqual(
    commandFor(codex, { prompt: 'TASK' }),
    ['codex', 'exec', '--json', '--skip-git-repo-check', 'TASK'],
  )
  assert.deepEqual(
    commandFor(codex, { prompt: 'TASK', resume: 'th-9' }),
    ['codex', 'exec', '--json', '--skip-git-repo-check', 'resume', 'th-9', 'TASK'],
  )
})

check('cursor-agent asks for plain text, because nothing here reads its stream', () => {
  assert.deepEqual(commandFor(PRESETS['cursor-agent'], { prompt: 'TASK' }), ['cursor-agent', '-p', 'TASK', '-o', 'text'])
})

check('a task with spaces stays one argument', () => {
  const argv = commandFor(hermes, { prompt: 'fix the build -- and then stop' })
  assert.deepEqual(argv, ['hermes', 'chat', '-q', 'fix the build -- and then stop'])
  assert.equal(argv.length, 4)
})

check('{extra} expands to nothing when there is nothing', () => {
  const argv = buildArgv({ argv: ['a', '{extra}', 'b'] }, { prompt: 'T' })
  assert.deepEqual(argv, ['a', 'b'])
})

check('a placeholder glued to a flag drops as a whole', () => {
  const argv = buildArgv({ argv: ['--resume={resume}', '{prompt}'] }, { prompt: 'T' })
  assert.deepEqual(argv, ['T'])
})

check('normalizeRunner refuses a runner that would never receive the task', () => {
  assert.throws(() => normalizeRunner({ id: 'mine', bin: 'mine' }), /\{prompt\}/)
  assert.throws(() => normalizeRunner({ bin: 'mine', argv: ['{prompt}'] }), /runner id/)
  assert.throws(() => normalizeRunner({ id: 'mine' }), /needs "bin"/)
})

check('normalizeRunner defaults to plain unless it names a reader', () => {
  const plain = normalizeRunner({ id: 'mine', bin: 'mine', argv: ['-p', '{prompt}'], stream: 'ndjson', parse: 'curl' })
  assert.equal(plain.parse, 'plain', 'an unknown reader falls back to plain')
  assert.equal(plain.stream, 'ndjson')
  const known = normalizeRunner({ id: 'mine2', bin: 'mine', argv: ['-p', '{prompt}'], stream: 'ndjson', parse: 'claude' })
  assert.equal(known.parse, 'claude')
})

check('a company runner shows up in the list, and cannot shadow a preset id twice', () => {
  const ids = runnerIds([{ id: 'mine' }, { id: 'claude' }, { id: 'mine' }])
  assert.equal(ids.filter(id => id === 'mine').length, 1)
  assert.equal(ids.filter(id => id === 'claude').length, 1)
  assert.ok(ids.indexOf('mine') > ids.indexOf('dsh'), 'company runners come after the presets')
})

check('a company runner is found by id and by label, before the presets', () => {
  const custom = [normalizeRunner({ id: 'mine', label: 'My Agent', bin: 'mine', argv: ['{prompt}'] })]
  assert.equal(runnerFor('mine', custom).bin, 'mine')
  assert.equal(runnerFor('My Agent', custom).id, 'mine')
  assert.equal(runnerFor('CLAUDE').id, 'claude', 'labels and ids are case-insensitive')
})

console.log(`\n${passed} checks passed${process.exitCode ? ' - with failures above' : ''}`)
