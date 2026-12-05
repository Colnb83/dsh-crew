// dsh-crew: connects the crew (lib/crew.js) to DSH.
// - every agent gets tools to start, watch and stop workers
// - the web server gets /crew/api, which the Crew page and the `crew` shell command use
import { createRequire } from 'node:module'
import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { Crew, CLIS } from './crew.js'

export const name = 'dsh-crew'
export const inject = ['agents', 'tools', 'webServer']

const TOOL_HINT = `Use this instead of running claude -p, kimi -p or grok -p through the shell: a worker started here has a name and a boss, and the user can watch it live on the Crew page.`
const text = value => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }]
const output = { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => text(value) }
const seconds = (value, fallback, max) => Math.min(max, Math.max(0, Number.isFinite(value) ? value : fallback)) * 1000

export async function apply(ctx, config = {}) {
  const log = message => ctx.logger?.warn?.('dsh-crew: %s', message)
  const crew = new Crew({ stateDir: config?.stateDir || undefined, maxRunning: config?.maxRunning || 12, log })
  const sessions = new Map() // session id -> { id, parent, status }

  try { crew.url = ctx.webServer.getOrigin() } catch { crew.url = `http://127.0.0.1:${ctx.webServer.port}` }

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
  crew.onFinish = (worker, waited) => {
    if (waited || worker.startedBy.kind !== 'session') return
    const agent = ctx.agents.get(worker.startedBy.id)
    if (!agent) return
    loadLlm().then(lib => {
      if (!lib?.freezeMessage || !lib?.MessageId) return
      const body = JSON.stringify(crew.report(worker))
      agent.followup(lib.freezeMessage({ id: lib.MessageId(`dsh-crew:${worker.id}:finished`), role: 'user',
        content: [{ type: 'text', text: `[crew] Worker ${worker.name} (${worker.id}) ${worker.status === 'done' ? 'finished' : worker.status === 'stopped' ? 'was stopped from the Crew page' : 'failed'}. This message is from the crew add-on, not from the user.\n${body}` }],
        source: { kind: 'dsh-crew', form: 'relay' } }))
    }).catch(error => log(`could not tell the lead that ${worker.name} finished: ${error}`))
  }

  // ---- tools
  const decorate = agent => {
    const me = { kind: 'session', id: agent.id }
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
          cli: { type: 'string', description: `Which CLI runs the task: ${Object.keys(CLIS).join(', ')}, or another command that takes -p <prompt>. Not needed with "as" when the team member has one, or with "command".` },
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
    const disposers = []
    for (const tool of tools) {
      try { disposers.push(agent.ctx.tools.register({ ...tool, output })) }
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
  // A page may change things only if it is this DSH's own page; a worker's `crew` command proves itself with the token.
  const fromPage = req => req.headers['x-crew-request'] === '1'
    && (req.headers.origin === undefined || (() => { try { return new URL(req.headers.origin).host === req.headers.host } catch { return false } })())
  const fromWorker = req => req.headers['x-crew-token'] === crew.token
  const state = () => {
    const workers = crew.list()
    const roots = new Set(workers.map(worker => worker.root))
    return {
      workers: workers.map(worker => crew.summary(worker)),
      sessions: [...sessions.values()].filter(session => roots.has(rootOf(session.id))).map(session => ({ ...session, root: rootOf(session.id) })),
      team: crew.team, clis: Object.keys(CLIS), now: new Date().toISOString(),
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
      if (method === 'GET' && parts[0] === 'state') { json(res, 200, state()); return }
      if (parts[0] === 'team' && method === 'PUT') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        json(res, 200, { team: crew.setTeam((await body(req)).team) }); return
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
      if (method === 'POST' && parts[0] === 'start') {
        if (!fromWorker(req)) { json(res, 403, { error: 'Only a worker started by the crew can start workers this way' }); return }
        const request = await body(req)
        const parent = crew.get(request.parent)
        if (!parent) { json(res, 400, { error: 'Unknown parent worker' }); return }
        json(res, 200, crew.report(crew.start({ ...request, cwd: request.cwd || parent.cwd }, { kind: 'worker', id: parent.id }))); return
      }
      json(res, 404, { error: 'Not found' })
    } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : String(error) }) }
  } })

  ctx.effect(() => () => { stopHttp(); crew.stopAll(); crew.saveNow(); for (const dispose of undo.values()) dispose() })
  ctx.logger?.info?.('dsh-crew ready: the Crew entry in the sidebar shows every worker')
}
