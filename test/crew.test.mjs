// Drives the real Crew class against a throwaway state dir to prove the runner wiring: load, list, add,
// persist, resolve, refuse. No agent is started and the live state is never touched.
// Run with: node test/crew.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Crew } from '../lib/crew.js'

const dir = mkdtempSync(join(tmpdir(), 'crew-check-'))
const crew = new Crew({ stateDir: dir })

assert.deepEqual(crew.runnerIds(), ['claude', 'kimi', 'grok', 'cursor-agent', 'codex', 'hermes', 'dsh'])
console.log(`ok   presets: ${crew.runnerIds().join(', ')}`)

crew.addRunner({ id: 'mine', label: 'My Agent', bin: 'mine', argv: ['-p', '{prompt}', '--model', '{model}'] })
assert.ok(crew.runnerIds().includes('mine'), 'the added runner is listed')
assert.equal(crew.runners.length, 1)
console.log('ok   a runner added to a company is listed')

const reopened = new Crew({ stateDir: dir })
assert.ok(reopened.runnerIds().includes('mine'), 'the added runner came back after a restart')
assert.equal(reopened.runners[0].label, 'My Agent')
console.log('ok   it survives a restart')

let refused
try { crew.addRunner({ id: 'broken', bin: 'broken' }) } catch (error) { refused = error }
assert.match(refused?.message ?? '', /\{prompt\}/)
assert.ok(!crew.runnerIds().includes('broken'), 'a refused runner is not stored')
console.log('ok   a runner that would never receive the task is refused, and not stored')

// The rule loop, reached the way the host reaches it: through a team member.
crew.setTeam([{ name: 'Builder', role: 'builds things' }, { name: 'Reviewer' }])
assert.equal(crew.rulesOf('Builder').sections.length, 0)
const made = crew.proposeRule('Builder', { summary: 'rewrote the whole file again', edits: [{ op: 'add', id: 'small-diffs', text: 'Change only the lines the task names.' }] })
assert.equal(crew.ruleSummary().find(entry => entry.name === 'Builder').waiting, 1)
assert.equal(crew.ruleSummary().find(entry => entry.name === 'Reviewer').waiting, 0, 'a proposal belongs to one agent')
crew.adoptRule('Builder', made.version, { lesson: 'he said stop rewriting the file' })
const summary = crew.ruleSummary().find(entry => entry.name === 'Builder')
assert.equal(summary.sections, 1)
assert.equal(summary.waiting, 0)
assert.ok(summary.chars > 0)
console.log('ok   an agent can propose a rule, and only the owner makes it live')

let offTeam
try { crew.proposeRule('Nobody', { summary: 'x', edits: [{ op: 'add', id: 'a', text: 'b' }] }) } catch (error) { offTeam = error }
assert.match(offTeam?.message ?? '', /on the team/)
console.log('ok   a run that is not on the team cannot propose one')

console.log('\ncrew wiring ok')
