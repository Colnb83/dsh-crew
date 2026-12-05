// The board: tasks with comment threads, who each is assigned to, approvals, and spend per agent.
// Assigning a task to an agent, or commenting on it, wakes that agent with the task and its thread.
// An agent can hand subtasks to its reports; it is woken again when they finish.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const STATUSES = ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled']
const CLOSED = new Set(['done', 'cancelled'])
const now = () => new Date().toISOString()
const clip = (text, max) => { const value = String(text ?? ''); return value.length > max ? `${value.slice(0, max)} …` : value }
const MAX_RUNS = 12
const PERMISSION_FLAGS = /allowed-?tools|skip-permissions|permission-mode|always-approve|--auto|--yolo|-y$/i

export class Board {
  constructor(crew) {
    this.crew = crew
    this.tasks = new Map(); this.approvals = new Map(); this.waiters = new Set()
    this.goals = new Map(); this.projects = new Map(); this.routines = new Map()
    this.counter = 0
    this.notifySession = undefined // (sessionId, text): tell a DSH session about a task it created
    const read = (file, fallback) => { try { return JSON.parse(readFileSync(join(crew.stateDir, file), 'utf8')) } catch { return fallback } }
    const saved = read('board.json', { tasks: [], approvals: [], counter: 0 })
    for (const task of saved.tasks ?? []) { delete task.activeRun; this.tasks.set(task.id, task) }
    for (const approval of saved.approvals ?? []) this.approvals.set(approval.id, approval)
    for (const goal of saved.goals ?? []) this.goals.set(goal.id, goal)
    for (const project of saved.projects ?? []) this.projects.set(project.id, project)
    for (const routine of saved.routines ?? []) this.routines.set(routine.id, routine)
    this.ids = saved.ids ?? { G: 0, P: 0, R: 0 }
    this.clock = setInterval(() => { try { this.runDue() } catch (error) { crew.log(`routines: ${error}`) } }, 20000)
    this.clock.unref?.()
    this.counter = saved.counter ?? this.tasks.size
    crew.finishHooks.push(worker => { if (worker.taskId) this.runEnded(worker) })
  }
  save() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      const path = join(this.crew.stateDir, 'board.json')
      try {
        writeFileSync(`${path}.tmp`, JSON.stringify({ counter: this.counter, ids: this.ids, tasks: [...this.tasks.values()], approvals: [...this.approvals.values()],
          goals: [...this.goals.values()], projects: [...this.projects.values()], routines: [...this.routines.values()] }, null, 1))
        renameSync(`${path}.tmp`, path)
      } catch (error) { this.crew.log(`could not save the board: ${error}`) }
    }, 200)
    this.timer.unref?.()
  }

  stop() { clearInterval(this.clock) }

  // ---- goals and projects: why the work is being done, and where
  saveGoal({ id, title, description, parent, status }) {
    let goal = id ? this.goals.get(id) : undefined
    if (id && !goal) throw new Error(`No goal ${id}`)
    if (!goal) {
      if (!String(title ?? '').trim()) throw new Error('A goal needs a title')
      goal = { id: `G-${++this.ids.G}`, title: '', description: '', status: 'active', createdAt: now() }
      this.goals.set(goal.id, goal)
    }
    if (title !== undefined && String(title).trim()) goal.title = clip(String(title).trim(), 300)
    if (description !== undefined) goal.description = clip(description, 8000)
    if (status !== undefined) { if (!['active', 'done', 'dropped'].includes(status)) throw new Error('A goal is active, done or dropped'); goal.status = status }
    if (parent !== undefined) {
      if (parent && !this.goals.has(parent)) throw new Error(`No goal ${parent}`)
      for (let at = parent, hops = 0; at; at = this.goals.get(at)?.parent) if (at === goal.id || ++hops > 50) throw new Error('A goal cannot sit under itself')
      goal.parent = parent || undefined
    }
    this.save()
    return goal
  }
  saveProject({ id, name, description, goal, cwd, archived }) {
    let project = id ? this.projects.get(id) : undefined
    if (id && !project) throw new Error(`No project ${id}`)
    if (!project) {
      if (!String(name ?? '').trim()) throw new Error('A project needs a name')
      project = { id: `P-${++this.ids.P}`, name: '', description: '', createdAt: now() }
      this.projects.set(project.id, project)
    }
    if (name !== undefined && String(name).trim()) project.name = clip(String(name).trim(), 200)
    if (description !== undefined) project.description = clip(description, 8000)
    if (goal !== undefined) { if (goal && !this.goals.has(goal)) throw new Error(`No goal ${goal}`); project.goal = goal || undefined }
    if (cwd !== undefined) project.cwd = String(cwd).trim() || undefined
    if (archived !== undefined) project.archived = archived === true || undefined
    this.save()
    return project
  }
  /** A task's goal, then that goal's parents, nearest first. */
  goalChain(task) {
    const chain = []
    for (let at = task.goal ?? this.projects.get(task.project)?.goal; at && chain.length < 20; at = this.goals.get(at)?.parent) { const goal = this.goals.get(at); if (!goal) break; chain.push(goal) }
    return chain
  }
  goalViews() {
    const tasks = this.list()
    const direct = id => tasks.filter(task => (task.goal ?? this.projects.get(task.project)?.goal) === id)
    const all = id => [...direct(id), ...[...this.goals.values()].filter(goal => goal.parent === id).flatMap(goal => all(goal.id))]
    return [...this.goals.values()].map(goal => { const under = all(goal.id); return { ...goal, tasks: under.length, done: under.filter(task => task.status === 'done').length, open: under.filter(task => !CLOSED.has(task.status)).length } })
  }

  // ---- routines: a task made again and again on a schedule
  saveRoutine(input) {
    let routine = input.id ? this.routines.get(input.id) : undefined
    if (input.id && !routine) throw new Error(`No routine ${input.id}`)
    if (!routine) {
      if (!String(input.title ?? '').trim()) throw new Error('A routine needs a title')
      routine = { id: `R-${++this.ids.R}`, title: '', description: '', enabled: true, every: { minutes: 60 }, createdAt: now() }
      this.routines.set(routine.id, routine)
    }
    if (input.title !== undefined && String(input.title).trim()) routine.title = clip(String(input.title).trim(), 300)
    if (input.description !== undefined) routine.description = clip(input.description, 30000)
    if (input.assignee !== undefined) { if (input.assignee && !this.agent(input.assignee)) throw new Error(`Nobody called ${input.assignee} is on the team`); routine.assignee = input.assignee ? this.agent(input.assignee).name : undefined }
    if (input.goal !== undefined) routine.goal = input.goal || undefined
    if (input.project !== undefined) routine.project = input.project || undefined
    if (input.enabled !== undefined) routine.enabled = input.enabled === true
    if (input.dailyAt !== undefined || input.minutes !== undefined) {
      if (input.dailyAt) {
        if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(input.dailyAt)) throw new Error('Write the time as HH:MM, for example 09:00')
        routine.every = { dailyAt: input.dailyAt.padStart(5, '0') }
      } else {
        const minutes = Math.round(Number(input.minutes))
        if (!(minutes >= 1)) throw new Error('Say how often: a number of minutes, or a time of day')
        routine.every = { minutes }
      }
      routine.nextAt = this.nextTime(routine, Date.now())
    }
    routine.nextAt ??= this.nextTime(routine, Date.now())
    this.save()
    return routine
  }
  removeRoutine(id) { if (!this.routines.delete(id)) throw new Error(`No routine ${id}`); this.save() }
  nextTime(routine, from) {
    if (routine.every.dailyAt) {
      const [hours, minutes] = routine.every.dailyAt.split(':').map(Number)
      const next = new Date(from); next.setHours(hours, minutes, 0, 0)
      if (next.getTime() <= from) next.setDate(next.getDate() + 1)
      return next.toISOString()
    }
    return new Date(from + routine.every.minutes * 60000).toISOString()
  }
  /** Make the routine's task now. It is skipped while the task from its last round is still open. */
  runRoutine(routine, by = `routine:${routine.id}`) {
    const last = routine.lastTask && this.tasks.get(routine.lastTask)
    routine.lastAt = now(); routine.nextAt = this.nextTime(routine, Date.now())
    if (last && !CLOSED.has(last.status) && last.status !== 'in_review') { routine.skipped = `${last.id} from the last round is still ${last.status.replace('_', ' ')}`; this.save(); return undefined }
    delete routine.skipped
    const task = this.create({ title: routine.title, description: routine.description, assignee: routine.assignee, goal: routine.goal, project: routine.project, by })
    routine.lastTask = task.id
    this.save()
    return task
  }
  runDue() {
    const at = Date.now()
    for (const routine of this.routines.values()) {
      if (!routine.enabled || !routine.nextAt || Date.parse(routine.nextAt) > at) continue
      try { this.runRoutine(routine) } catch (error) { routine.skipped = String(error.message ?? error); routine.nextAt = this.nextTime(routine, at); this.save() }
    }
  }

  // ---- reading
  get(id) {
    const task = this.tasks.get(String(id).toUpperCase())
    if (!task) throw new Error(`No task ${id}`)
    return task
  }
  list() { return [...this.tasks.values()] }
  children(id) { return this.list().filter(task => task.parent === id) }
  agent(name) { return this.crew.member(name) }
  reportsOf(name) { return this.crew.team.filter(member => member.reportsTo?.toLowerCase() === String(name).toLowerCase()) }
  /** What an agent has cost this calendar month, from the runs that reported a cost. */
  spend(name, month = now().slice(0, 7)) {
    let total = 0
    for (const worker of this.crew.list()) if (worker.member === name && worker.startedAt.startsWith(month) && worker.costUsd) total += worker.costUsd
    return total
  }

  // ---- writing
  note(task, by, kind, text, extra = {}) {
    const entry = { n: (task.thread.at(-1)?.n ?? 0) + 1, at: now(), by, kind, text: clip(text, 30000), ...extra }
    task.thread.push(entry); task.updatedAt = entry.at
    this.save()
    return entry
  }
  create({ title, description, assignee, parent, by, cwd, goal, project }) {
    title = String(title ?? '').trim()
    if (!title) throw new Error('A task needs a title')
    const member = assignee ? this.agent(assignee) : undefined
    if (assignee && !member) throw new Error(`Nobody called ${assignee} is on the team. Team: ${this.crew.team.map(entry => entry.name).join(', ') || '(empty)'}`)
    const parentTask = parent ? this.get(parent) : undefined
    if (goal && !this.goals.has(goal)) throw new Error(`No goal ${goal}`)
    if (project && !this.projects.has(project)) throw new Error(`No project ${project}`)
    project = project || parentTask?.project; goal = goal || (project ? undefined : parentTask?.goal)
    const task = { id: `T-${++this.counter}`, title: clip(title, 300), description: clip(description ?? '', 30000), status: 'todo',
      assignee: member?.name, parent: parentTask?.id, createdBy: by, createdAt: now(), updatedAt: now(), cwd: this.projects.get(project)?.cwd || cwd || parentTask?.cwd, goal: goal || undefined, project: project || undefined,
      thread: [], runs: [], sessions: {}, seen: {} }
    this.tasks.set(task.id, task)
    this.note(task, by, 'event', `created the task${member ? ` and assigned it to ${member.name}` : ''}`)
    if (parentTask) this.note(parentTask, by, 'event', `handed subtask ${task.id} "${task.title}" to ${member?.name ?? 'nobody yet'}`)
    this.wake(task)
    return task
  }
  comment(id, { by, text }) {
    const task = this.get(id)
    if (!String(text ?? '').trim()) throw new Error('The comment is empty')
    const entry = this.note(task, by, 'comment', text)
    // A person commenting on a finished task reopens it, so the agent picks the comment up.
    if (CLOSED.has(task.status) && (by === 'you' || by.startsWith('session:'))) this.setStatus(task, 'in_progress', by, 'reopened by a comment')
    if (by !== task.assignee) this.wake(task)
    return entry
  }
  update(id, { by, status, assignee, title, description, note, goal, project }) {
    const task = this.get(id)
    if (goal !== undefined) { if (goal && !this.goals.has(goal)) throw new Error(`No goal ${goal}`); task.goal = goal || undefined; if (goal) task.project = undefined }
    if (project !== undefined) { if (project && !this.projects.has(project)) throw new Error(`No project ${project}`); task.project = project || undefined; if (project) { task.goal = undefined; task.cwd = this.projects.get(project).cwd || task.cwd } }
    if (title !== undefined && String(title).trim()) task.title = clip(String(title).trim(), 300)
    if (description !== undefined) task.description = clip(description, 30000)
    if (assignee !== undefined && (assignee || undefined) !== task.assignee) {
      const member = assignee ? this.agent(assignee) : undefined
      if (assignee && !member) throw new Error(`Nobody called ${assignee} is on the team`)
      task.assignee = member?.name
      this.note(task, by, 'event', member ? `assigned the task to ${member.name}` : 'unassigned the task')
      if (member && !CLOSED.has(task.status)) this.wake(task)
    }
    if (status !== undefined && status !== task.status) {
      if (!STATUSES.includes(status)) throw new Error(`Status is one of: ${STATUSES.join(', ')}`)
      this.setStatus(task, status, by, note)
      if (by !== task.assignee && (status === 'todo' || status === 'in_progress')) this.wake(task)
    } else if (note) this.comment(id, { by, text: note })
    this.save()
    return task
  }
  setStatus(task, status, by, note) {
    if (task.status === status) return
    const before = task.status
    task.status = status
    this.note(task, by, 'status', `${before.replace('_', ' ')} → ${status.replace('_', ' ')}${note ? `: ${note}` : ''}`)
    if (CLOSED.has(status) && task.activeRun && by !== task.assignee) { try { this.crew.stop(task.activeRun) } catch { /* already over */ } }
    if (status === 'in_review' || status === 'blocked' || CLOSED.has(status)) this.tellUp(task, by)
  }
  /** Tell whoever handed out this task that it moved: the parent task's agent, or the DSH session that made it. */
  tellUp(task, by) {
    const latest = [...task.thread].reverse().find(entry => entry.kind === 'comment')
    const line = `${task.id} "${task.title}"${task.assignee ? ` (${task.assignee})` : ''} is now ${task.status.replace('_', ' ')}.${latest ? `\nLatest from ${latest.by}: ${clip(latest.text, 2000)}` : ''}`
    if (task.parent && this.tasks.has(task.parent)) {
      const parent = this.tasks.get(task.parent)
      this.note(parent, 'board', 'event', `Subtask ${line}`)
      if (by !== parent.assignee) this.wake(parent) // the boss who changed it itself needs no telling
    } else if (task.createdBy?.startsWith('session:')) {
      try { this.notifySession?.(task.createdBy.slice(8), `[crew] Task ${line}\nThis message is from the crew add-on, not from the user.`) } catch { /* the session is gone */ }
    }
  }

  // ---- waking agents
  /** Start the assignee on a task, if it has one that can run and is not already on it. */
  wake(task) {
    if (CLOSED.has(task.status) || !task.assignee) return
    const member = this.agent(task.assignee)
    // A position with nothing to run on is filled by a person or a DSH session: say so on the task instead of sitting silent.
    if (!member?.cli) { if (member) { task.waiting = `${member.name} has nothing set under "Runs on", so it will not start by itself. Set it on the Org page.`; this.save() } return }
    if (task.waiting?.includes('"Runs on"')) delete task.waiting
    if (task.activeRun && this.crew.get(task.activeRun)?.status === 'running') { task.pendingWake = true; return }
    if (member.paused) { task.waiting = `${member.name} is paused`; this.save(); return }
    if (member.budgetUsd && this.spend(member.name) >= member.budgetUsd) {
      member.paused = true; member.pausedWhy = 'budget'; this.crew.saveNow()
      task.waiting = `${member.name} reached its budget and is paused`
      this.note(task, 'board', 'event', `${member.name} has spent its $${member.budgetUsd} budget for this month and is paused. Raise the budget or resume the agent on the Org page.`)
      return
    }
    // A person's word resets the count; agents going back and forth on their own stop after MAX_RUNS runs.
    const lastPerson = task.thread.findLast(entry => entry.by === 'you' || entry.by.startsWith('session:') || entry.by.startsWith('routine:'))?.n ?? 0
    const runsSince = task.thread.filter(entry => entry.n > lastPerson && entry.kind === 'run' && entry.text === 'started working').length
    if (runsSince >= MAX_RUNS) {
      if (task.status !== 'blocked') this.setStatus(task, 'blocked', 'board', `${runsSince} runs without a word from you. Comment on the task to let it continue.`)
      return
    }
    delete task.waiting; delete task.pendingWake
    const resume = task.sessions[member.name]
    const seen = task.seen[member.name] ?? 0
    const prompt = resume ? this.followUp(task, member, seen) : this.brief(task, member)
    const extra = member.cli === 'claude' && !(member.extraArgs ?? []).some(arg => PERMISSION_FLAGS.test(arg)) ? ['--allowedTools', 'Bash(crew:*)'] : []
    let worker
    try {
      worker = this.crew.start({ as: member.name, prompt, resume, extra_args: extra, cwd: task.cwd, taskId: task.id, reports_to: '',
        env: { CREW_TASK_ID: task.id, CREW_AGENT: member.name } }, { kind: 'board', id: 'board' })
    } catch (error) {
      task.waiting = String(error.message ?? error)
      this.note(task, 'board', 'event', `Could not start ${member.name}: ${task.waiting}`)
      return
    }
    task.activeRun = worker.id; task.runs.push(worker.id); task.seen[member.name] = task.thread.at(-1)?.n ?? 0
    if (task.status === 'todo') this.setStatus(task, 'in_progress', member.name)
    this.note(task, member.name, 'run', 'started working', { run: worker.id })
  }
  threadText(task, after = 0) {
    return task.thread.filter(entry => entry.n > after && entry.kind !== 'run')
      .map(entry => `[${entry.at.slice(0, 16).replace('T', ' ')}] ${entry.by}: ${clip(entry.text, 4000)}`).join('\n')
  }
  brief(task, member) {
    const boss = member.reportsTo && this.agent(member.reportsTo) ? member.reportsTo : 'the owner (a person)'
    const reports = this.reportsOf(member.name)
    const parent = task.parent && this.tasks.get(task.parent)
    return [
      `You are ${member.name}${member.role ? `, ${member.role},` : ''} an agent on a team. You report to ${boss}.`,
      reports.length ? `These agents report to you: ${reports.map(entry => `${entry.name}${entry.role ? ` (${entry.role})` : ''}`).join(', ')}.` : 'Nobody reports to you.',
      '',
      `Your task is ${task.id}: ${task.title}`,
      task.description || '',
      parent ? `It is a subtask of ${parent.id}: ${parent.title}` : '',
      task.project && this.projects.get(task.project) ? `Project: ${this.projects.get(task.project).name}${this.projects.get(task.project).description ? ` — ${this.projects.get(task.project).description}` : ''}` : '',
      ...this.goalChain(task).map((goal, index) => `${index ? 'which serves the goal' : 'Why this matters — the goal'}: ${goal.title}${goal.description ? ` — ${goal.description}` : ''}`),
      '',
      'The conversation on this task so far:',
      this.threadText(task) || '(nothing yet)',
      '',
      'How to work:',
      '- Do the task. Your final reply is posted on the task as your comment, so make it the result or a clear status.',
      '- These shell commands talk to the task board:',
      '    crew comment "text"                          post a progress note on this task',
      '    crew status done|in_review|blocked --note "why"   say where this task stands when you stop',
      '    crew goals                                   list the goals and projects',
      reports.length ? '    crew task new --to <agent> "title" --body "details"   hand a subtask to one of your reports; you are woken when it finishes' : '',
      '    crew tasks                                   list the tasks',
      '    crew ask "question"                          ask the owner for approval or a decision',
      reports.length ? '- You have agents under you, so run this as a team, not one step at a time. First split the task into parts. Every part that does not need the result of another part goes out NOW, in this run, each to a different report where you can, so they work at the same time. `crew task new` returns straight away, so call it once per part, one after the other, before you stop. Hold back only a part that truly needs another part\'s result, and say which.' : '',
      reports.length ? '- If one of your reports has agents under it, give it the whole of its area and let it split the work further. Do not do your reports\' work yourself.' : '',
      reports.length ? '- When you are woken because a subtask finished: hand out any part that has now become possible, and if other subtasks are still open, say so and stop again. Finish only when every part is in and you have checked it.' : '',
      reports.length ? '- If you handed out subtasks and are waiting for them, say so and stop. You will be woken with their results.' : '',
      '- If you are stuck or need the owner, set the status to blocked with a note and stop.',
      '- These commands are the only way to reach the board. If one fails, report the error in your reply and stop; do not look for another way in.',
    ].filter(line => line !== '').join('\n')
  }
  followUp(task, member, seen) {
    return `There is new activity on your task ${task.id} "${task.title}" (now ${task.status.replace('_', ' ')}):\n${this.threadText(task, seen) || '(no new comments; you were asked to continue)'}\n\nContinue. The same crew commands as before are available. Your final reply is posted on the task.`
  }
  runEnded(worker) {
    const task = this.tasks.get(worker.taskId)
    if (!task) return
    const name = worker.member ?? worker.name
    if (task.activeRun === worker.id) delete task.activeRun
    if (worker.sessionId) task.sessions[name] = worker.sessionId
    const cost = worker.costUsd ? ` ($${worker.costUsd.toFixed(2)})` : ''
    if (worker.status === 'done') {
      if (worker.result?.trim()) this.note(task, name, 'comment', worker.result, { run: worker.id })
      this.note(task, name, 'run', `finished working${cost}`, { run: worker.id })
      const open = this.children(task.id).some(child => !CLOSED.has(child.status))
      if (task.status === 'in_progress' && !open && !task.pendingWake) this.setStatus(task, 'in_review', 'board', `${name} stopped without setting a status`)
    } else if (worker.status === 'stopped') {
      this.note(task, name, 'run', `was stopped${cost}`, { run: worker.id })
    } else {
      const tail = this.crew.eventsOf(worker.id).slice(-6).map(event => clip(event.text, 300)).join('\n')
      this.note(task, name, 'run', `run failed${cost}\n${tail}`, { run: worker.id })
      delete task.sessions[name] // start fresh next time rather than resume a broken session
      if (!CLOSED.has(task.status)) this.setStatus(task, 'blocked', 'board', `${name}'s run failed`)
    }
    this.save()
    if (task.pendingWake && worker.status === 'done') this.wake(task)
  }

  // ---- approvals: an agent asks the owner something and waits for the answer
  ask({ by, taskId, text }) {
    if (!String(text ?? '').trim()) throw new Error('Ask a question')
    const approval = { id: `A-${this.approvals.size + 1}`, by, taskId, text: clip(text, 8000), status: 'pending', askedAt: now() }
    this.approvals.set(approval.id, approval)
    if (taskId && this.tasks.has(taskId)) this.note(this.tasks.get(taskId), by, 'ask', text, { approval: approval.id })
    this.save()
    return approval
  }
  decide(id, { approved, note }) {
    const approval = this.approvals.get(id)
    if (!approval) throw new Error(`No request ${id}`)
    if (approval.status !== 'pending') throw new Error('That was already answered')
    approval.status = approved ? 'approved' : 'denied'; approval.note = clip(note ?? '', 8000); approval.answeredAt = now()
    const task = approval.taskId && this.tasks.get(approval.taskId)
    const waited = [...this.waiters].filter(waiter => waiter.id === id)
    for (const waiter of waited) waiter.wake()
    if (task) {
      this.note(task, 'you', 'answer', `${approved ? 'Approved' : 'Denied'}${approval.note ? `: ${approval.note}` : ''} (answer to ${approval.by}: "${clip(approval.text, 200)}")`)
      if (!waited.length) this.wake(task) // nobody was waiting on the line, so wake the agent with the answer
    }
    this.save()
    return approval
  }
  waitApproval(id, timeoutMs) {
    return new Promise(resolve => {
      const approval = this.approvals.get(id)
      if (!approval || approval.status !== 'pending') { resolve(approval); return }
      const waiter = { id, wake: () => { clearTimeout(timer); this.waiters.delete(waiter); resolve(approval) } }
      const timer = setTimeout(waiter.wake, timeoutMs)
      this.waiters.add(waiter)
    })
  }

  // ---- views
  summary(task) {
    const { id, title, status, assignee, parent, createdBy, createdAt, updatedAt, waiting, goal, project } = task
    const running = task.activeRun && this.crew.get(task.activeRun)?.status === 'running' ? task.activeRun : undefined
    return { id, title, status, assignee, parent, createdBy, createdAt, updatedAt, waiting, goal, project, running, comments: task.thread.filter(entry => entry.kind === 'comment').length }
  }
  detail(task) {
    return { ...this.summary(task), description: task.description, cwd: task.cwd, thread: task.thread,
      subtasks: this.children(task.id).map(child => this.summary(child)),
      runs: task.runs.map(id => this.crew.get(id)).filter(Boolean).map(worker => this.crew.summary(worker)) }
  }
  agents() {
    return this.crew.team.map(member => {
      const runs = this.crew.running().filter(worker => worker.member === member.name)
      return { ...member, spendUsd: this.spend(member.name), running: runs.map(worker => ({ id: worker.id, taskId: worker.taskId, lastLine: worker.lastLine })),
        openTasks: this.list().filter(task => task.assignee === member.name && !CLOSED.has(task.status)).length }
    })
  }
  /** Short text of a task for a model or the command line. */
  card(task, withThread = false) {
    const card = { id: task.id, title: task.title, status: task.status, assignee: task.assignee ?? 'nobody', parent: task.parent,
      subtasks: this.children(task.id).map(child => `${child.id} ${child.status} ${child.assignee ?? ''} ${child.title}`) }
    if (withThread) { card.description = task.description; card.thread = this.threadText(task).split('\n').slice(-40) }
    return card
  }
}
