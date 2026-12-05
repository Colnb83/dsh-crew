// One rule loop per crew agent: what the agent has learned from the owner's corrections, versioned, and only
// live once the owner adopts it. Built on lib/playbook/spec.js and store.js (adapted from harness2).
import { join } from 'node:path'
import { Store } from './store.js'
import { describeEdits, estimateCost, foldSections, validateEdits } from './spec.js'

/** What one agent's rules may cost in the prompt it is started with, in characters. */
export const PLAYBOOK_CHARS = 2400

const stores = new Map()

const slug = name => String(name ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent'

/** The store for one agent of one company. Kept in memory: the status is read on every page poll. */
export function playbookFor(stateDir, agent) {
  const dir = join(stateDir, 'playbooks', slug(agent))
  let store = stores.get(dir)
  if (!store) { store = new Store(dir).init(); stores.set(dir, store) }
  return store
}

/** What the page and the tools show for one agent. */
export function playbookView(stateDir, agent) {
  return playbookFor(stateDir, agent).status()
}

/**
 * The adopted rules as one block, or '' when the agent has learned nothing yet. This is what goes at the top of
 * every run of that agent, so it is capped.
 */
export function playbookBlock(stateDir, agent, maxChars = PLAYBOOK_CHARS) {
  if (!agent) return ''
  const sections = playbookFor(stateDir, agent).adoptedSections()
  if (!sections.length) return ''
  const body = sections.map(section => `## ${section.title}\n${section.text}`).join('\n\n')
  return `Rules you have learned from the owner's corrections. Follow them without being reminded.\n\n${body}`.slice(0, maxChars)
}

/** A one-line reminder of how to turn a correction into a rule, added to every crew agent's prompt. */
export const RULE_HINT = 'When the owner corrects your work, turn that correction into one narrow rule: crew rule propose --summary "what you got wrong" --id <short-name> --text "the rule, imperative and specific". It is only a proposal; the owner adopts it in the Crew page, and then it applies to every run of yours.'

/**
 * Record one proposed version. Pre-flight runs against the folded preview before anything is written, so a
 * version that breaks a rule id or the budget is refused rather than half-applied.
 */
export function propose(stateDir, agent, input) {
  if (!agent) throw new Error('Only a team member can have rules: this run is not on the team.')
  const store = playbookFor(stateDir, agent)
  const edits = validateEdits(input.edits)
  const current = store.adoptedSections()
  const ids = new Set(current.map(section => section.id))
  for (const edit of edits) {
    if (edit.op !== 'add' && !ids.has(edit.id)) {
      throw new Error(`cannot ${edit.op} "${edit.id}": ${agent} has no rule called that. Rules now: ${[...ids].join(', ') || '(none)'}. Use op "add" to create one.`)
    }
    if (edit.op === 'add' && ids.has(edit.id)) {
      throw new Error(`cannot add "${edit.id}": ${agent} already has a rule with that id. Use op "update" to replace its text.`)
    }
  }
  const preview = foldSections([...store.specs, { id: '__candidate__', parentId: store.adoptedSpecId, edits }], '__candidate__')
  const cost = estimateCost(preview)
  if (cost.chars > PLAYBOOK_CHARS) {
    throw new Error(`this version would cost ${cost.chars} characters (about ${cost.tokens} tokens), over the ${PLAYBOOK_CHARS}-character budget. Tighten a rule, or drop one with op "remove".`)
  }
  const { spec, created } = store.addSpec({ edits, summary: input.summary, source: input.source ?? 'agent' })
  if (created) store.reopen(spec.id)
  return { version: spec.id, created, applied: describeEdits(spec.edits), totalChars: cost.chars, waiting: store.proposals().length }
}

/** Make one proposed version live for this agent from its next run. Reversible: adopt an older id. */
export function adopt(stateDir, agent, version, options = {}) {
  const store = playbookFor(stateDir, agent)
  const spec = store.adopt(String(version))
  const lesson = options.lesson ? store.addLesson(String(options.lesson), { specId: spec.id }) : null
  const status = store.status()
  return { adopted: spec.id, sections: status.sections, totalChars: status.totalChars, estimatedTokens: status.estimatedTokens, waiting: status.proposalCount, lesson }
}

/** Turn one proposal down, keeping what was learned from it. */
export function reject(stateDir, agent, version, lesson) {
  const store = playbookFor(stateDir, agent)
  const spec = store.reject(String(version))
  const recorded = store.addLesson(
    lesson ? String(lesson) : `turned down ${spec.id}: ${spec.summary || 'no reason given'}`,
    { specId: spec.id },
  )
  return { rejected: spec.id, waiting: store.proposals().length, lesson: recorded }
}

/** For tests and for a cold look at what one agent has. */
export const forgetCachedStores = () => stores.clear()
