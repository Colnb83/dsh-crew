// dsh-crew: connects the crew (lib/crew.js) to DSH.
// - every agent gets tools to start, watch and stop workers
// - the web server gets /crew/api, which the Crew page and the `crew` shell command use
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Crew, dshModels } from './crew.js'
import { Board, STATUSES } from './board.js'

export const name = 'dsh-crew'
export const inject = ['agents', 'tools', 'webServer']

const TOOL_HINT = `Use this instead of running claude -p, kimi -p or grok -p through the shell: a worker started here has a name and a boss, and the user can watch it live on the Crew page.`
const text = value => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }]
const output = { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => text(value) }
const seconds = (value, fallback, max) => Math.min(max, Math.max(0, Number.isFinite(value) ? value : fallback)) * 1000

export async function apply(ctx, config = {}) {
  const log = message => ctx.logger?.warn?.('dsh-crew: %s', message)
  const sessions = new Map() // session id -> { id, parent, status }
  const baseDir = config?.stateDir || join(homedir(), '.dsh', 'state', 'crew')
  let origin
  try { origin = ctx.webServer.getOrigin() } catch { origin = `http://127.0.0.1:${ctx.webServer.port}` }

  // ---- companies: each has its own team, board, goals and runs. "main" lives in the state folder itself.
  const companies = new Map()
  const sessionCompany = new Map() // root session id -> company id
  const makeCompany = (id, name) => {
    const crew = new Crew({ stateDir: id === 'main' ? baseDir : join(baseDir, 'companies', id), maxRunning: config?.maxRunning || 12, log })
    const board = new Board(crew)
    crew.url = origin
    crew.onFinish = (worker, waited) => {
      if (waited || worker.startedBy.kind !== 'session') return
      const how = worker.status === 'done' ? 'finished' : worker.status === 'stopped' ? 'was stopped from the Crew page' : 'failed'
      tellSession(worker.startedBy.id, `[crew] Worker ${worker.name} (${worker.id}) ${how}. This message is from the crew add-on, not from the user.\n${JSON.stringify(crew.report(worker))}`)
    }
    board.notifySession = (sessionId, message) => tellSession(sessionId, message)
    const company = { id, name, crew, board }
    companies.set(id, company)
    return company
  }
  const saveCompanies = () => writeFileSync(join(baseDir, 'companies.json'), JSON.stringify([...companies.values()].map(({ id, name }) => ({ id, name })), null, 1))
  mkdirSync(baseDir, { recursive: true })
  let listed = []
  try { listed = JSON.parse(readFileSync(join(baseDir, 'companies.json'), 'utf8')) } catch { /* first start */ }
  if (!listed.some(entry => entry.id === 'main')) listed.unshift({ id: 'main', name: 'Main' })
  for (const entry of listed) { try { makeCompany(entry.id, entry.name) } catch (error) { log(`could not open company ${entry.name}: ${error}`) } }
  const main = companies.get('main')
  const findCompany = name => name ? companies.get(name) ?? [...companies.values()].find(entry => entry.name.toLowerCase() === String(name).toLowerCase()) : undefined
  const companyOfWorker = id => [...companies.values()].find(entry => entry.crew.get(id))
  // Lets the tool code below say `crew` and `board` and get the ones of the company its session is working for.
  const follow = pick => new Proxy({}, { get: (_target, key) => { const real = pick(); const value = real[key]; return typeof value === 'function' ? value.bind(real) : value },
    set: (_target, key, value) => { pick()[key] = value; return true } })

  // ---- tell a lead when a worker it is not waiting for has finished
  let llm
  const loadLlm = async () => {
    if (llm !== undefined) return llm
    try {
      const require = createRequire(realpathSync(process.argv[1]))
      llm = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-llm')).href)
    } catch { llm = null }
    return llm
  }
  let sent = 0
  const tellSession = (sessionId, message) => {
    const agent = ctx.agents.get(sessionId)
    if (!agent) return
    loadLlm().then(lib => {
      if (!lib?.freezeMessage || !lib?.MessageId) return
      agent.followup(lib.freezeMessage({ id: lib.MessageId(`dsh-crew:${Date.now()}:${++sent}`), role: 'user',
        content: [{ type: 'text', text: message }], source: { kind: 'dsh-crew', form: 'relay' } }))
    }).catch(error => log(`could not message session ${sessionId}: ${error}`))
  }

  // ---- tools
  const decorate = agent => {
    const me = { kind: 'session', id: agent.id }
    const company = () => companies.get(sessionCompany.get(rootOf(agent.id))) ?? main
    const crew = follow(() => company().crew), board = follow(() => company().board)
    sessions.set(agent.id, { id: agent.id, parent: agent.session?.header?.parentSession, status: agent.status })
    const mine = id => {
      const worker = crew.get(id) ?? crew.list().filter(entry => entry.root === rootOf(agent.id) && entry.name.toLowerCase() === String(id).toLowerCase()).at(-1)
      if (!worker) throw new Error(`No worker ${id}. Call worker_list to see them.`)
      return worker
    }
    const waitFor = (ids, options) => crew.wait(ids, options)
    const tools = [
      { name: 'worker_start', timeoutMs: 620000,
        description: `Start a worker agent: a Claude, Kimi or Grok CLI (or any shell command) given one task. ${TOOL_HINT} Returns once the worker finishes, or after wait_s seconds with status "running"; then call worker_wait. Start several workers with wait_s: 0 and wait for them together. A worker can start helpers of its own with the shell command \`crew run <cli> "<task>"\`; they appear underneath it.`,
        parameters: { type: 'object', additionalProperties: false, properties: {
          cli: { type: 'string', description: `Which CLI runs the task: ${company().crew.runnerIds().join(', ')}, or another command that takes -p <prompt>. Not needed with "as" when the team member has one, or with "command".` },
          prompt: { type: 'string', description: 'The task, complete and self-contained: the worker knows nothing else.' },
          model: { type: 'string', description: 'Model for the CLI, passed through unchanged. Leave out for the CLI\'s default.' },
          extra_args: { type: 'array', items: { type: 'string' }, description: 'Extra flags for the CLI, one item per argument, for example permission flags.' },
          command: { type: 'string', description: 'Instead of cli and prompt: a full shell command to run as the worker. Its output is shown as plain text.' },
          as: { type: 'string', description: 'A team member\'s name (see worker_list). Fills in that member\'s role, boss, CLI, model, flags and standing instructions.' },
          name: { type: 'string', description: 'Short name shown on the Crew page, for example "tests" or "reviewer".' },
          role: { type: 'string', description: 'What this worker is for, in a few words.' },
          reports_to: { type: 'string', description: 'Name or id of the worker this one reports to. Leave out to report to you.' },
          cwd: { type: 'string', description: 'Working directory. Defaults to where DSH runs.' },
          wait_s: { type: 'number', description: 'Seconds to wait for it to finish before returning. Default 60, at most 600.' },
        } },
        execute: async (args, execution) => {
          const worker = crew.start({ ...args, cwd: args.cwd || cwdOf(agent) }, me)
          await waitFor([worker.id], { timeoutMs: seconds(args.wait_s, 60, 600), signal: execution?.signal })
          return crew.report(worker)
        } },
      { name: 'worker_wait', timeoutMs: 620000,
        description: 'Wait until a worker finishes and get its result. With no ids: waits for any of your running workers. Returns every listed worker\'s status; one still running shows what it is doing now.',
        parameters: { type: 'object', additionalProperties: false, properties: {
          ids: { type: 'array', items: { type: 'string' }, description: 'Worker ids or names. Leave out for all your running workers.' },
          all: { type: 'boolean', description: 'Wait for all of them rather than the first to finish.' },
          wait_s: { type: 'number', description: 'Seconds to wait. Default 120, at most 600.' },
        } },
        execute: async (args, execution) => {
          const workers = args.ids?.length ? args.ids.map(mine) : crew.running().filter(worker => worker.root === rootOf(agent.id))
          if (!workers.length) return { workers: [], note: 'No workers are running.' }
          await waitFor(workers.map(worker => worker.id), { timeoutMs: seconds(args.wait_s, 120, 600), all: args.all === true, signal: execution?.signal })
          return { workers: workers.map(worker => crew.report(worker)) }
        } },
      { name: 'worker_output', timeoutMs: 30000,
        description: 'Read what a worker has done so far: its recent activity, and its result once it has finished.',
        parameters: { type: 'object', additionalProperties: false, required: ['id'], properties: {
          id: { type: 'string', description: 'Worker id or name.' },
          lines: { type: 'number', description: 'How many recent activity lines. Default 30.' },
        } },
        execute: async args => crew.report(mine(args.id), Math.min(200, Math.max(1, args.lines ?? 30))) },
      { name: 'worker_stop', timeoutMs: 30000,
        description: 'Stop a worker and every worker under it.',
        parameters: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string', description: 'Worker id or name.' } } },
        execute: async args => { const worker = crew.stop(mine(args.id).id); await crew.wait([worker.id], { timeoutMs: 7000 }); return crew.report(worker) } },
      { name: 'worker_list', timeoutMs: 30000,
        description: 'List the team (the standing positions and who each reports to) and the workers started under this session, as a tree.',
        parameters: { type: 'object', additionalProperties: false, properties: {} },
        execute: async () => {
          const root = rootOf(agent.id)
          const branch = parent => crew.childrenOf(parent).map(worker => ({ ...crew.report(worker), role: worker.role, workers: branch({ kind: 'worker', id: worker.id }) }))
          const under = [...sessions.values()].filter(session => rootOf(session.id) === root).flatMap(session => branch({ kind: 'session', id: session.id }))
          return { team: crew.team.map(member => ({ name: member.name, role: member.role, reports_to: member.reportsTo ?? 'lead', cli: member.cli, model: member.model })), workers: under }
        } },
    ]
    const by = `session:${agent.id}`
    tools.push(
      { name: 'task_create', timeoutMs: 30000,
        description: 'Put a task on the crew\'s task board and assign it to a team member (see worker_list for the team). The agent is started on it right away, works with its own reports, and you get a message when the task is finished, in review or blocked. Use this for work that should have a thread the user can follow and comment on; use worker_start for a quick one-off.',
        parameters: { type: 'object', additionalProperties: false, required: ['title'], properties: {
          title: { type: 'string', description: 'Short title.' },
          description: { type: 'string', description: 'Everything the agent needs: goal, context, what done looks like.' },
          assignee: { type: 'string', description: 'Team member\'s name. Leave out to park the task unassigned.' },
          parent: { type: 'string', description: 'Id of the task this is a subtask of, for example T-3.' },
          goal: { type: 'string', description: 'Id of the goal this work serves, for example G-2 (see goal_list). The agent is told the goal behind its task.' },
          project: { type: 'string', description: 'Id of the project it belongs to, for example P-1. The agent then works in that project\'s folder.' },
        } },
        execute: async args => board.card(board.create({ ...args, by, cwd: cwdOf(agent) })) },
      { name: 'task_list', timeoutMs: 30000,
        description: 'List the tasks on the crew\'s board that are not closed, with status and assignee.',
        parameters: { type: 'object', additionalProperties: false, properties: { all: { type: 'boolean', description: 'Include done and cancelled tasks.' } } },
        execute: async args => ({ tasks: board.list().filter(task => args.all || !['done', 'cancelled'].includes(task.status)).map(task => `${task.id} [${task.status}] ${task.assignee ?? 'nobody'}: ${task.title}`) }) },
      { name: 'task_get', timeoutMs: 30000,
        description: 'Read one task: description, subtasks and the recent thread.',
        parameters: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string' } } },
        execute: async args => board.card(board.get(args.id), true) },
      { name: 'task_update', timeoutMs: 30000,
        description: `Comment on a task, or change its status or assignee. A comment wakes the assigned agent with what you wrote. Statuses: ${STATUSES.join(', ')}.`,
        parameters: { type: 'object', additionalProperties: false, required: ['id'], properties: {
          id: { type: 'string' }, comment: { type: 'string', description: 'What to tell the agent or record on the thread.' },
          status: { type: 'string', enum: STATUSES }, assignee: { type: 'string' },
        } },
        execute: async args => {
          if (args.status !== undefined || args.assignee !== undefined) board.update(args.id, { by, status: args.status, assignee: args.assignee })
          if (args.comment) board.comment(args.id, { by, text: args.comment })
          return board.card(board.get(args.id))
        } })
    tools.push(
      { name: 'goal_list', timeoutMs: 30000,
        description: 'List the goals and projects of the company this session works for, with how many of their tasks are done, and the companies that exist.',
        parameters: { type: 'object', additionalProperties: false, properties: {} },
        execute: async () => ({ company: company().name, companies: [...companies.values()].map(entry => entry.name),
          goals: board.goalViews().map(goal => `${goal.id} [${goal.status}] ${goal.title} (${goal.done}/${goal.tasks} tasks done)${goal.parent ? `, part of ${goal.parent}` : ''}`),
          projects: [...board.projects.values()].filter(project => !project.archived).map(project => `${project.id} ${project.name}${project.goal ? `, for ${project.goal}` : ''}${project.cwd ? `, in ${project.cwd}` : ''}`) }) },
      { name: 'goal_create', timeoutMs: 30000,
        description: 'Add a goal: what the company is trying to achieve. Tasks and projects linked to it carry it as their reason.',
        parameters: { type: 'object', additionalProperties: false, required: ['title'], properties: {
          title: { type: 'string' }, description: { type: 'string', description: 'What success looks like.' }, parent: { type: 'string', description: 'Id of the larger goal this one serves.' } } },
        execute: async args => board.saveGoal(args) },
      { name: 'company_use', timeoutMs: 30000,
        description: 'Choose which company this session works for from now on: its team, tasks, goals and workers. Sessions start in the company called Main.',
        parameters: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: { type: 'string', description: 'Company name, as goal_list shows them.' } } },
        execute: async args => {
          const chosen = findCompany(args.name)
          if (!chosen) throw new Error(`No company called ${args.name}. Companies: ${[...companies.values()].map(entry => entry.name).join(', ')}`)
          sessionCompany.set(rootOf(agent.id), chosen.id)
          return { company: chosen.name, team: chosen.crew.team.map(member => member.name) }
        } })
    tools.push(
      { name: 'runner_list', timeoutMs: 30000,
        description: 'List the CLIs agents can run on in this company: the built-in presets (claude, kimi, grok, cursor-agent, codex, hermes, dsh) plus any runner added here, with the command each one builds.',
        parameters: { type: 'object', additionalProperties: false, properties: {} },
        execute: async () => { const crew = company().crew; return { ids: crew.runnerIds(), custom: crew.runners } } },
      { name: 'runner_add', timeoutMs: 30000,
        description: 'Add a CLI the team can run agents on, when it is not one of the built-in presets. Give the command and its arguments with {prompt}, {model}, {resume} and {extra} as placeholders; they are filled for each run and a flag left with no value is dropped. It is stored with the company and offered under Runs on.',
        parameters: { type: 'object', additionalProperties: false, required: ['id', 'bin', 'argv'], properties: {
          id: { type: 'string', description: 'Short id: lowercase letters, digits, dash or underscore.' },
          label: { type: 'string', description: 'What the Org page shows, for example "Hermes".' },
          bin: { type: 'string', description: 'The command to run.' },
          argv: { type: 'array', items: { type: 'string' }, description: 'Its arguments, in order, with the placeholders.' },
          stream: { type: 'string', enum: ['plain', 'ndjson'], description: 'plain shows its text as it arrives; ndjson needs a parser that knows the shape.' },
          parse: { type: 'string', enum: ['claude', 'kimi', 'codex', 'dsh', 'plain'], description: 'Which reader understands its line-by-line JSON.' },
          streamFlags: { type: 'array', items: { type: 'string' }, description: 'Flags added at the end when a run wants line-by-line JSON and did not pass its own output format.' },
          note: { type: 'string', description: 'What was checked, and what still needs checking.' } } },
        execute: async args => company().crew.addRunner(args) },
      { name: 'agent_rules', timeoutMs: 30000,
        description: 'What an agent has learned from the owner\'s corrections: the rules it now works by, and the proposals waiting for the owner. Use action "list" for the whole team or "show" for one agent. Only the owner can adopt or turn down a proposal, on the agent\'s page under Crew → Org; tell them it is waiting there.',
        parameters: { type: 'object', additionalProperties: false, required: ['action'], properties: {
          action: { type: 'string', enum: ['list', 'show'], description: 'list the team, or show one agent.' },
          agent: { type: 'string', description: 'Team member name. Needed for show.' } } },
        execute: async args => {
          const crew = company().crew
          if (args.action === 'show') {
            const agent = String(args.agent ?? '').trim()
            if (!agent) throw new Error('Say which agent')
            return crew.rulesOf(agent)
          }
          if (args.action && args.action !== 'list') throw new Error('Only the owner can adopt or turn down a rule, on the agent\'s page under Crew → Org')
          return { rules: crew.ruleSummary() }
        } })
    const disposers = []
    for (const tool of tools) {
      // DSH wants plain JSON back, so drop empty fields before handing a result over.
      const execute = async (args, execution) => JSON.parse(JSON.stringify(await tool.execute(args, execution) ?? {}))
      try { disposers.push(agent.ctx.tools.register({ ...tool, execute, output })) }
      catch (error) { log(`could not add ${tool.name} to session ${agent.id}: ${error}`) }
    }
    return () => { for (const dispose of disposers) { try { dispose() } catch { /* the agent is gone */ } } }
  }
  const cwdOf = agent => { try { return agent.session?.header?.cwd ?? agent.session?.header?.workingDirectory } catch { return undefined } }
  const rootOf = id => { for (let seen = 0, at = id; seen < 50; seen++) { const parent = sessions.get(at)?.parent; if (!parent) return at; at = parent } return id }

  const undo = new Map()
  for (const agent of ctx.agents.list()) undo.set(agent.id, decorate(agent))
  ctx.on('agent/created', async ({ agent }) => { if (!undo.has(agent.id)) undo.set(agent.id, decorate(agent)); return undefined })
  ctx.on('agent/status', ({ agent, status }) => { const session = sessions.get(agent.id); if (session) session.status = status })
  ctx.on('agent/disposed', ({ agent }) => { undo.get(agent.id)?.(); undo.delete(agent.id); const session = sessions.get(agent.id); if (session) session.status = 'closed' })

  // ---- web: /crew/api
  const json = (res, status, value) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
    res.end(JSON.stringify(value))
  }
  const body = async req => {
    let size = 0; const chunks = []
    for await (const chunk of req) { size += chunk.length; if (size > 512 * 1024) throw new Error('Request too large'); chunks.push(chunk) }
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
  }
  // A page may change things only if it is this DSH's own page; a worker's `crew` command proves itself with its own pass.
  // A request that carries a worker's pass is that worker, never the page, whatever other headers it sends.
  const fromPage = req => req.headers['x-crew-request'] === '1' && !req.headers['x-crew-ticket']
    &&(req.headers.origin === undefined || (() => { try { return new URL(req.headers.origin).host === req.headers.host } catch { return false } })())
  // The running worker whose pass the request carries, and the company it belongs to.
  const callerOf = req => {
    const ticket = req.headers['x-crew-ticket']
    if (typeof ticket !== 'string' || !ticket) return undefined
    for (const company of companies.values()) {
      const worker = company.crew.get(company.crew.tickets.get(ticket))
      if (worker?.status === 'running') return { worker, company }
    }
    return undefined
  }
  const fromWorker = req => Boolean(callerOf(req))
  // Every model this DSH can use right now, asked from DSH itself (built-in DeepSeek ones included); the settings file is the fallback.
  let dshList = dshModels(), dshAt = 0
  const refreshModels = async () => {
    if (Date.now() - dshAt < 60000) return
    dshAt = Date.now()
    const llm = ctx.get?.('llm')
    if (!llm?.listProviders) return
    const models = []
    for (const provider of llm.listProviders()) {
      try { for (const model of await llm.listModels(provider.id)) models.push({ value: `${provider.id}:${model.id}`, label: `${provider.name || provider.id} · ${model.name || model.id}` }) }
      catch { /* a provider that cannot list right now is left out */ }
    }
    if (models.length) dshList = { models, fallback: dshModels().fallback }
  }
  const addCompany = name => {
    if ([...companies.values()].some(entry => entry.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is already a company called ${name}`)
    let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'company'
    while (companies.has(id)) id += '-2'
    const made = makeCompany(id, name)
    saveCompanies()
    return made
  }

  // ---- company builder: a conversation with a model that asks what you want and proposes a company to create
  const builderFile = join(baseDir, 'builder.json')
  let builder
  try { builder = JSON.parse(readFileSync(builderFile, 'utf8')) || undefined } catch { /* none yet */ }
  const saveBuilder = () => writeFileSync(builderFile, JSON.stringify(builder ?? null, null, 1))
  if (builder?.busy) { builder.busy = false; builder.messages.push({ role: 'note', text: 'The builder was cut off by a restart. Send your message again.' }) }
  const builderBrief = () => [
    'You are the company builder inside DSH Crew. Your job is to help the owner set up a "company": a team of AI agents with a reporting line, the goals they work towards, and optionally projects and routines.',
    'How to work:',
    '- Talk to the owner in short, plain sentences. No jargon.',
    '- Ask ONE question at a time and wait for the answer. Ask only what you need: what the company is for, what the main goals are, what kinds of work need doing, what the agents should run on, and anything that repeats on a schedule. Five or six questions is usually enough; fewer if the owner has already told you.',
    '- Do not use any tools or run any commands. Only talk.',
    '- Build a deep chain of command, not one boss with everybody under it. The levels are: the top agent; under it a few heads, each over a group of related departments (for example an Engineering-Head and a Quality-Head); under each head its department leads; under each lead the agents that do the hands-on work. Anything but a very small company (three hands-on agents or fewer, or the owner asks for flat) has all four levels.',
    '- Use only real jobs: the kinds of work the owner named. Never invent job titles to fill the chart. When a department needs more hands, add more of the SAME job and number them: Tester-1, Tester-2, Tester-3.',
    '- Testing is the biggest department. Give the test lead at least three testers, and give every tester two or three helpers of its own that report to that tester (Tester-1-A, Tester-1-B, and so on), so a tester splits its testing between its helpers and they all run at the same time. That makes testing five levels deep. Do the same for any other job the owner says is heavy.',
    '- One of your questions must be how the owner wants the company organised: which departments, and who should be in charge of each. Suggest a structure for them to say yes or no to.',
    '- Write each agent\'s "instructions" for its place in the chain. The top agent, the heads and the leads do not do the hands-on work: they split a task into parts, hand each part to one of their own reports with `crew task new --to NAME`, check what comes back, and report up. Name each lead\'s reports in its instructions. A worker does its part and reports to its lead. A tester with helpers splits its testing between them, does the final check itself, and reports to the test lead.',
    '- Before the plan block, show the chain of command as an indented list, one agent per line under its boss, so the owner can see who reports to whom.',
    '- When you know enough, propose the company. Describe it in a few plain lines, then give the full plan as one fenced block that starts with ```company and contains only JSON in exactly this shape:',
    '```company',
    JSON.stringify({ name: 'Company name', agents: [{ name: 'Short-Name', role: 'what it is for', reportsTo: 'name of its boss, or empty if it reports to the owner', runsOn: 'dsh', model: '', instructions: 'how this agent should always work' }],
      goals: [{ title: 'A goal', description: 'what success looks like', parent: 'title of the bigger goal, or empty' }],
      projects: [{ name: 'Project', goal: 'title of its goal', folder: 'absolute folder the agents work in, or empty' }],
      routines: [{ title: 'What to do each time', description: 'details', assignee: 'agent name', minutes: 60, dailyAt: '' }],
      firstTasks: [{ title: 'A first task', description: 'details', assignee: 'agent name', goal: 'title of its goal' }] }, null, 1),
    '```',
    '- Rules for the plan: agent names are short, with no spaces (use a dash). At least one agent reports to the owner. A manager\'s reports name it in reportsTo. For a routine give either minutes or dailyAt ("HH:MM"), not both. Leave out projects, routines or firstTasks if there are none (use an empty list).',
    `- "runsOn" is one of: ${main.crew.runnerIds().join(', ')}. "dsh" means DSH itself running one of its models. Ask the owner what the agents should run on; never choose a paid model for them without asking. If they have no preference use "dsh" with an empty model, which means their DSH default.`,
    `- For a "dsh" agent, "model" is empty (the DSH default) or exactly one of these values: ${dshList.models.slice(0, 60).map(entry => entry.value).join(', ') || '(none listed)'}. For claude, kimi or grok, leave "model" empty unless the owner names one.`,
    '- After the plan, tell the owner they can press "Create this company" below it, or ask you for changes. Every time the plan changes, give the whole block again.',
    `Companies that already exist (pick a different name): ${[...companies.values()].map(entry => entry.name).join(', ')}.`,
  ].join('\n')
  const planIn = text => {
    const found = [...String(text).matchAll(/```company\s*([\s\S]*?)```/g)].at(-1)
    if (!found) return undefined
    try { const plan = JSON.parse(found[1]); return plan && typeof plan === 'object' && Array.isArray(plan.agents) ? plan : undefined } catch { return undefined }
  }
  const builderTurn = text => {
    const prompt = builder.sessionId ? text : `${builderBrief()}\n\n${text}`
    const folder = join(baseDir, 'builder')
    mkdirSync(folder, { recursive: true })
    const worker = main.crew.start({ cli: 'dsh', model: builder.model || undefined, prompt, name: 'Company Builder', role: 'asks what you want and proposes a company', resume: builder.sessionId, cwd: folder }, { kind: 'board', id: 'builder' })
    if (worker.status === 'running') builder.busy = worker.id
    else builder.messages.push({ role: 'note', text: `The builder could not start: ${main.crew.eventsOf(worker.id, 0).filter(event => event.kind === 'error' || event.kind === 'note').map(event => event.text).join(' ') || worker.status}` })
    saveBuilder()
  }
  main.crew.finishHooks.push(worker => {
    if (!builder || builder.busy !== worker.id) return
    builder.busy = false
    if (worker.sessionId) builder.sessionId = worker.sessionId
    if (worker.status === 'done' && worker.result) {
      const plan = planIn(worker.result)
      if (plan) builder.plan = plan
      builder.messages.push({ role: 'builder', text: String(worker.result).replace(/```company[\s\S]*?```/g, '').replace(/\n{3,}/g, '\n\n').trim() || 'Here is the plan.', plan: Boolean(plan) })
    } else if (worker.status !== 'stopped') {
      builder.messages.push({ role: 'note', text: `The builder stopped without an answer (${worker.status}). ${main.crew.eventsOf(worker.id, 0).filter(event => event.kind === 'error' || event.kind === 'note').map(event => event.text).slice(-2).join(' ')}` })
    }
    saveBuilder()
  })
  /** Turn the builder's plan into a real company. Everything is checked by the same code the page uses. */
  const createFromPlan = (plan, startTasks) => {
    const name = String(plan.name ?? '').trim()
    if (!name) throw new Error('The plan has no company name. Ask the builder to name it.')
    const words = value => String(value ?? '').trim()
    const agents = (plan.agents ?? []).filter(agent => words(agent.name))
    if (!agents.length) throw new Error('The plan has no agents.')
    const team = agents.map(agent => {
      const cli = main.crew.runnerIds().includes(words(agent.runsOn ?? agent.cli)) ? words(agent.runsOn ?? agent.cli) : 'dsh'
      const model = words(agent.model)
      return { name: words(agent.name).replace(/\s+/g, '-'), role: words(agent.role), reportsTo: words(agent.reportsTo).replace(/\s+/g, '-') || undefined, cli,
        model: cli === 'dsh' && model && !dshList.models.some(entry => entry.value === model) ? undefined : model || undefined, instructions: words(agent.instructions) || undefined }
    })
    const company = addCompany(name)
    const { crew, board } = company
    const skipped = []
    const attempt = (what, work) => { try { return work() } catch (error) { skipped.push(`${what}: ${error.message ?? error}`) } }
    crew.setTeam(team)
    const goalIds = new Map()
    for (const goal of plan.goals ?? []) attempt(`goal ${goal.title}`, () => goalIds.set(words(goal.title).toLowerCase(), board.saveGoal({ title: goal.title, description: goal.description }).id))
    for (const goal of plan.goals ?? []) if (words(goal.parent) && goalIds.has(words(goal.parent).toLowerCase())) attempt(`goal ${goal.title}`, () => board.saveGoal({ id: goalIds.get(words(goal.title).toLowerCase()), parent: goalIds.get(words(goal.parent).toLowerCase()) }))
    const goalOf = title => goalIds.get(words(title).toLowerCase())
    for (const project of plan.projects ?? []) attempt(`project ${project.name}`, () => board.saveProject({ name: project.name, goal: goalOf(project.goal), cwd: words(project.folder) || undefined }))
    for (const routine of plan.routines ?? []) attempt(`routine ${routine.title}`, () => board.saveRoutine({ title: routine.title, description: routine.description, assignee: words(routine.assignee).replace(/\s+/g, '-') || undefined,
      ...(words(routine.dailyAt) ? { dailyAt: words(routine.dailyAt) } : { minutes: Number(routine.minutes) > 0 ? Number(routine.minutes) : 1440 }), enabled: false }))
    if (startTasks) for (const task of plan.firstTasks ?? []) attempt(`task ${task.title}`, () => board.create({ title: task.title, description: task.description, assignee: words(task.assignee).replace(/\s+/g, '-') || undefined, goal: goalOf(task.goal), by: 'you' }))
    return { id: company.id, name, skipped }
  }
  const builderView = () => builder ? { model: builder.model, messages: builder.messages, busy: Boolean(builder.busy), plan: builder.plan, created: builder.created } : undefined

  const state = ({ id, crew, board }) => {
    refreshModels().catch(error => log(`models: ${error}`))
    const workers = crew.list()
    const roots = new Set(workers.map(worker => worker.root))
    return {
      workers: workers.map(worker => crew.summary(worker)),
      sessions: [...sessions.values()].filter(session => roots.has(rootOf(session.id))).map(session => ({ ...session, root: rootOf(session.id) })),
      team: crew.team, clis: crew.runnerIds(), runners: crew.runnerList(), rules: crew.ruleSummary(), now: new Date().toISOString(), dsh: dshList,
      agents: board.agents(), tasks: board.list().map(task => board.summary(task)), statuses: STATUSES,
      approvals: [...board.approvals.values()].filter(approval => approval.status === 'pending' || Date.now() - Date.parse(approval.answeredAt) < 86400000),
      spendUsd: crew.team.reduce((total, member) => total + board.spend(member.name), 0),
      goals: board.goalViews(), projects: [...board.projects.values()], routines: [...board.routines.values()],
      builder: builderView(),
      company: id, companies: [...companies.values()].map(entry => ({ id: entry.id, name: entry.name })),
    }
  }
  const stopHttp = ctx.webServer.register({ kind: 'prefix', path: '/crew', handler: async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const parts = url.pathname.split('/').filter(Boolean).slice(2) // after /crew/api
    const method = req.method ?? 'GET'
    try {
      if (!url.pathname.startsWith('/crew/api/')) { json(res, 404, { error: 'Not found' }); return }
      // Same door as the rest of DSH: a signed-in browser of this DSH, or a worker the crew started.
      if (!fromWorker(req)) {
        const connection = ctx.get('connection')
        const address = req.socket?.remoteAddress ?? ''
        const rejected = connection?.requestRejection ? connection.requestRejection({ headers: req.headers })
          : /^(::1|127\.|::ffff:127\.)/.test(address) ? undefined : 403
        if (rejected) { json(res, rejected, { error: 'Open DSH in this browser first' }); return }
      }
      // Which company: the one the worker belongs to, or the one the page names.
      const company = callerOf(req)?.company || companies.get(url.searchParams.get('c')) || main
      const { crew, board } = company
      if (method === 'GET' && parts[0] === 'state') { json(res, 200, state(company)); return }
      // What each agent learned from your corrections. An agent proposes; only the page can adopt or turn down.
      if (method === 'GET' && parts[0] === 'rules') {
        const agent = url.searchParams.get('agent') ?? callerOf(req)?.worker?.member
        if (!agent) { json(res, 400, { error: 'Say which agent: ?agent=Name' }); return }
        if (!crew.member(agent)) { json(res, 404, { error: `Nobody called ${agent} is on the team` }); return }
        json(res, 200, crew.rulesOf(agent)); return
      }
      if (method === 'POST' && parts[0] === 'rules' && parts[1] === 'propose') {
        const who = callerOf(req)?.worker
        if (!who) { json(res, 403, { error: 'Only a running agent can propose a rule' }); return }
        if (!who.member) { json(res, 400, { error: `${who.name} is not on the team, so it has nowhere to keep a rule` }); return }
        json(res, 200, crew.proposeRule(who.member, await body(req))); return
      }
      if (method === 'POST' && parts[0] === 'rules' && (parts[1] === 'adopt' || parts[1] === 'reject')) {
        if (!fromPage(req)) { json(res, 403, { error: 'Only the Crew page can adopt or turn down a rule' }); return }
        const payload = await body(req)
        const agent = String(payload.agent ?? '').trim()
        if (!agent) { json(res, 400, { error: 'Name the agent the rule belongs to' }); return }
        json(res, 200, parts[1] === 'adopt'
          ? crew.adoptRule(agent, payload.version, { lesson: payload.lesson })
          : crew.rejectRule(agent, payload.version, payload.lesson)); return
      }
      // The CLIs this company can run agents on: the presets in runners.js, plus any it added itself.
      if (method === 'GET' && parts[0] === 'runners') { json(res, 200, { ids: crew.runnerIds(), custom: crew.runners }); return }
      if (method === 'POST' && parts[0] === 'runners') {
        if (!fromPage(req)) { json(res, 403, { error: 'Only the Crew page can add a runner' }); return }
        const made = crew.addRunner(await body(req))
        json(res, 200, { added: made.id, ids: crew.runnerIds(), custom: crew.runners })
        return
      }
      if (parts[0] === 'companies' && method === 'DELETE') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const gone = companies.get(parts[1])
        if (!gone) throw new Error('No such company')
        if (gone.id === 'main') throw new Error('Main cannot be deleted')
        gone.board.stop(); gone.crew.stopAll(); gone.crew.saveNow()
        companies.delete(gone.id)
        for (const [session, id] of sessionCompany) if (id === gone.id) sessionCompany.delete(session)
        saveCompanies()
        // Its files are moved aside, not destroyed, so a mistake can be undone by hand.
        const from = join(baseDir, 'companies', gone.id), bin = join(baseDir, 'companies', '.deleted')
        try { mkdirSync(bin, { recursive: true }); renameSync(from, join(bin, `${gone.id}-${Date.now()}`)) } catch (error) { log(`could not move ${from}: ${error}`) }
        json(res, 200, { deleted: gone.name }); return
      }
      if (parts[0] === 'companies' && (method === 'POST' || method === 'PATCH')) {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const name = String((await body(req)).name ?? '').trim()
        if (!name) throw new Error('A company needs a name')
        if ([...companies.values()].some(entry => entry.name.toLowerCase() === name.toLowerCase() && entry.id !== parts[1])) throw new Error(`There is already a company called ${name}`)
        if (method === 'PATCH') { const existing = companies.get(parts[1]); if (!existing) throw new Error('No such company'); existing.name = name; saveCompanies(); json(res, 200, { id: existing.id, name }); return }
        const made = addCompany(name)
        json(res, 200, { id: made.id, name }); return
      }
      if (parts[0] === 'builder') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const input = method === 'DELETE' ? {} : await body(req)
        if (method === 'DELETE' || parts[1] === 'start') {
          if (builder?.busy) { try { main.crew.stop(builder.busy) } catch { /* already gone */ } }
          builder = undefined
          if (parts[1] === 'start') {
            builder = { model: String(input.model ?? ''), messages: [], busy: false, startedAt: new Date().toISOString() }
            const first = String(input.first ?? '').trim()
            if (first) { builder.messages.push({ role: 'you', text: first }); builderTurn(`The owner's first message:\n${first}`) }
            else builderTurn('The owner has just opened the company builder. Greet them in one short sentence and ask your first question.')
          }
          saveBuilder()
        } else if (parts[1] === 'message') {
          if (!builder) throw new Error('Start the builder first')
          if (builder.busy) throw new Error('The builder is still answering')
          const text = String(input.text ?? '').trim()
          if (!text) throw new Error('Write something first')
          builder.messages.push({ role: 'you', text })
          builderTurn(text)
        } else if (parts[1] === 'create') {
          if (!builder?.plan) throw new Error('There is no plan yet')
          const made = createFromPlan(builder.plan, input.startTasks === true)
          builder.created = made
          builder.messages.push({ role: 'note', text: `Created the company "${made.name}".${made.skipped.length ? ` Left out: ${made.skipped.join('; ')}` : ''}` })
          saveBuilder()
        } else { json(res, 404, { error: 'Not found' }); return }
        json(res, 200, { builder: builderView() }); return
      }
      if (['goals', 'projects', 'routines'].includes(parts[0])) {
        if (method === 'GET') { json(res, 200, parts[0] === 'goals' ? { goals: board.goalViews(), projects: [...board.projects.values()] } : { [parts[0]]: [...board[parts[0]].values()] }); return }
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const input = { ...await body(req), id: parts[1] }
        if (parts[0] === 'goals') { json(res, 200, board.saveGoal(input)); return }
        if (parts[0] === 'projects') { json(res, 200, board.saveProject(input)); return }
        if (method === 'DELETE') { board.removeRoutine(parts[1]); json(res, 200, {}); return }
        if (parts[2] === 'run') { const routine = board.routines.get(parts[1]); if (!routine) throw new Error('No such routine'); const made = board.runRoutine(routine, 'you'); json(res, 200, { task: made?.id, skipped: routine.skipped }); return }
        json(res, 200, board.saveRoutine(input)); return
      }
      if (parts[0] === 'team' && method === 'PUT') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const team = crew.setTeam((await body(req)).team)
        // An agent that has just been given something to run on picks up the tasks that were waiting for that.
        for (const task of board.list()) if (task.waiting?.includes('"Runs on"')) { try { board.wake(task) } catch (error) { log(String(error)) } }
        json(res, 200, { team }); return
      }
      if (parts[0] === 'workers' && parts[1]) {
        const worker = crew.get(parts[1])
        if (!worker) { json(res, 404, { error: 'No such worker' }); return }
        if (method === 'GET' && !parts[2]) {
          json(res, 200, { worker: { ...crew.summary(worker), task: worker.task, result: worker.result }, events: crew.eventsOf(worker.id, Number(url.searchParams.get('after')) || 0) }); return
        }
        if (method === 'POST' && parts[2] === 'stop') {
          if (!fromPage(req) && !fromWorker(req)) { json(res, 403, { error: 'Not allowed' }); return }
          json(res, 200, { worker: crew.summary(crew.stop(worker.id)) }); return
        }
        if (method === 'GET' && parts[2] === 'wait') {
          if (!fromWorker(req)) { json(res, 403, { error: 'Not allowed' }); return }
          await crew.wait([worker.id], { timeoutMs: seconds(Number(url.searchParams.get('s')), 25, 50) })
          json(res, 200, crew.report(worker)); return
        }
      }
      // Who is speaking: the owner at the page, or the agent whose worker runs the `crew` command.
      const speaker = callerOf(req)?.worker
      const who = speaker ? speaker.member ?? speaker.name : 'you'
      const may = fromPage(req) || fromWorker(req)
      if (parts[0] === 'tasks') {
        if (method === 'GET' && !parts[1]) { json(res, 200, { tasks: board.list().map(task => board.summary(task)) }); return }
        if (method === 'GET') { json(res, 200, board.detail(board.get(parts[1]))); return }
        if (!may) { json(res, 403, { error: 'Not allowed' }); return }
        const input = await body(req)
        if (method === 'POST' && !parts[1]) {
          json(res, 200, board.summary(board.create({ ...input, parent: input.parent ?? (input.subtask ? speaker?.taskId : undefined), by: who, cwd: input.cwd || speaker?.cwd }))); return
        }
        if (method === 'POST' && parts[2] === 'comments') { board.comment(parts[1], { by: who, text: input.text }); json(res, 200, board.detail(board.get(parts[1]))); return }
        if (method === 'PATCH') { json(res, 200, board.summary(board.update(parts[1], { ...input, by: who }))); return }
      }
      if (parts[0] === 'approvals') {
        if (method === 'POST' && !parts[1]) {
          if (!fromWorker(req)) { json(res, 403, { error: 'Not allowed' }); return }
          const input = await body(req)
          json(res, 200, board.ask({ by: who, taskId: input.taskId ?? speaker?.taskId, text: input.text })); return
        }
        if (method === 'GET' && parts[2] === 'wait') {
          json(res, 200, await board.waitApproval(parts[1], seconds(Number(url.searchParams.get('s')), 25, 50)) ?? { status: 'unknown' }); return
        }
        if (method === 'POST' && parts[1]) {
          if (!fromPage(req)) { json(res, 403, { error: 'Only the owner answers requests' }); return }
          json(res, 200, board.decide(parts[1], await body(req))); return
        }
      }
      if (parts[0] === 'agents' && parts[1] && method === 'PATCH') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const member = crew.member(decodeURIComponent(parts[1]))
        if (!member) { json(res, 404, { error: 'No such agent' }); return }
        const input = await body(req)
        if (input.paused !== undefined) { member.paused = input.paused === true || undefined; member.pausedWhy = member.paused ? 'by you' : undefined }
        if (input.budgetUsd !== undefined) member.budgetUsd = Number(input.budgetUsd) > 0 ? Number(input.budgetUsd) : undefined
        crew.saveNow()
        if (!member.paused) for (const task of board.list()) if (task.assignee === member.name && task.waiting) board.wake(task)
        json(res, 200, { agent: member }); return
      }
      if (method === 'POST' && parts[0] === 'start') {
        if (!fromWorker(req)) { json(res, 403, { error: 'Only a worker started by the crew can start workers this way' }); return }
        const request = await body(req)
        const parent = callerOf(req).worker
        json(res, 200, crew.report(crew.start({ ...request, cwd: request.cwd || parent.cwd }, { kind: 'worker', id: parent.id }))); return
      }
      json(res, 404, { error: 'Not found' })
    } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : String(error) }) }
  } })

  ctx.effect(() => () => { stopHttp(); for (const { crew, board } of companies.values()) { board.stop(); crew.stopAll(); crew.saveNow() } for (const dispose of undo.values()) dispose() })
  ctx.logger?.info?.('dsh-crew ready: the Crew entry in the sidebar shows every worker')
}
