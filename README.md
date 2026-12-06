# dsh-crew (deprecated)

> **This project is deprecated.** It has been renamed and continues as **The Collective**:
> https://github.com/Colnb83/The-Collective
>
> All new work (the redesigned page, voice, the extra looks) happens there. This repository is no longer updated.

An add-on for DeepSeek Harness (DSH) that gives it a team of agents, the way Paperclip has one. You stay in DSH; a **Crew** entry appears in its sidebar.

Agents can run on **any model your DSH knows** (local models included), or on the Claude, Codex, Kimi or Grok command-line tools. You can mix them in one company.

- **Org chart.** Named agents, each with a role, a boss, what it runs on, standing instructions and an optional monthly budget.
- **Tasks with threads.** Give a task to an agent and it starts right away. Everything said about the task stays on its thread.
- **Delegation.** An agent hands subtasks to the agents that report to it, and is woken when they finish. Results travel back up the chart.
- **Talk to agents.** Comment on a task and the agent is woken with what you wrote, in the same session, so it remembers.
- **Inbox.** What needs you: questions from agents, work ready to check, stuck tasks, paused agents.
- **Goals and projects.** Say what you are trying to achieve; agents are told the goal behind each task.
- **Routines.** The same task given to an agent on a schedule.
- **Costs and budgets.** Spend per agent this month; an agent that reaches its budget is paused.
- **Companies.** Separate teams, tasks and goals, with a switcher.
- **Live runs.** Every run of every agent, as a tree, with live activity and a Stop button.
- **The Collective.** The whole company as a live picture: who reports to whom, and who is working right now.

## What you need

- DSH installed and working (`dsh` 0.2 or newer), with at least one model set up.
- Node 22 or newer (DSH already needs it).
- Optional: the `claude`, `kimi`, `grok` or `codex` command-line tools, signed in, if you want agents to run on those. Without them, agents can run on DSH itself.

## Install

    git clone https://github.com/Colnb83/dsh-crew.git ~/dsh-crew
    ~/dsh-crew/add-to-web.sh

Restart DSH. **Crew** is now in the sidebar.

The script adds the add-on to your normal DSH profile (`~/.dsh/profiles/web`) and keeps a backup of the file it changes next to it (`package.json.bak-crew`). To take it out again:

    ~/dsh-crew/add-to-web.sh --remove

To update later: `cd ~/dsh-crew && git pull`, then restart DSH.

## The quick way: the Company Builder

**Crew → Company Builder** is the first page you see. Pick the model the builder should run on (any model your DSH knows), say what the company should do (or pick an example, such as "Reverse Works", a company that takes software apart and rebuilds it) and press **Start**. It asks you a few questions, one at a time: what the company is for, its goals, what the agents should run on, anything that should repeat. Then it shows a plan: the agents and who reports to whom, goals, projects, routines and first tasks.

- Ask for changes in the chat until the plan is right.
- **Create this company** makes it as a new company. Nothing is created before you press it.
- Routines are created switched off, so nothing runs on a schedule until you turn it on.
- First tasks are only given out if you tick the box, because that starts the agents working.
- **Start over** throws the conversation away.

## First steps

### 1. Add your agents

**Crew → Org → Add agent.** Fill in:

| Field | What to put |
| --- | --- |
| Name | What you will call it, for example `Builder`. |
| Role | A few words on what it is for. |
| Reports to | You, or another agent. This is what builds the hierarchy: an agent can hand work to the agents that report to it. |
| Runs on | `claude`, `kimi`, `grok`, `codex` (OpenAI Codex), or `dsh` (DSH itself, on any of its models). **If you leave this at "nothing", tasks will not start the agent by themselves.** |
| Model | For `dsh`: pick from the list of models your DSH knows, or leave it on your DSH default. For the others: the model name that tool expects, or empty for its default. |
| Extra flags | Extra options for the command-line tool, for example permission flags. |
| Standing instructions | How this agent should always work. Added to every task it gets. |
| Token price | For `dsh` and `codex` agents: what its model costs per million input, cached input and output tokens. Leave empty for a free local model. |
| Monthly budget | In dollars. When the agent's spend this month reaches it, the agent is paused. |

A simple start: one manager that reports to you, and one or two workers that report to the manager.

### 2. Give one a task

**Crew → Tasks → New task.** Write a title and the details, and choose who gets it. The agent starts straight away.

Click the task to see its thread: what the agent did, what it said, and any subtasks it handed out.

- **Comment** on the thread to steer it. The agent is woken with your comment.
- **Accept as done** when you are happy with work that is "in review".
- A comment on a finished task opens it again.

### 3. Keep an eye on the Inbox

**Crew → Inbox** lists what is waiting for you:

- a question from an agent — **Approve** or **Deny**, with a note if you like
- work ready for you to check
- tasks that are stuck, and why
- agents that are paused

### 4. Watch the work live

**Crew → Runs** shows every run as a tree: which session or agent started which. Click one for its live activity. **Stop** ends it and anything it started.

### 5. Or watch the Collective

**Crew → Collective** draws the company as a live map. Each agent is a node joined to its boss. An agent that is working lights up and spins, the line to its boss flows, and what it is doing shows under its name. Click an agent to open it on the Org page; click an entry in the bottom-left list to open its task.

## Using it from a normal DSH session

You do not have to use the Crew page. In any DSH session just say what you want in plain words. The examples below use a company called "Reverse Works" with a Manager and specialists under it; swap in your own company and agent names.

**Start a job for a company**

> Switch to the Reverse Works company, then give the Manager a task: reverse-engineer and rebuild the program in /path/to/program, rebuilt in Python. Tell me when it is done.

The session switches company, creates the task, and the Manager starts straight away and hands work down to its team. The session is told when the task is finished, in review or stuck, and passes that on to you.

- A session starts in the company called "Main". Name the company first, or the task lands in Main.
- Once switched, the session stays on that company. A new session starts in Main again.

**Tie the job to a goal**

> In Reverse Works, give the Dissector a task for the goal "Dissect software": take apart the installer in /path/to/installer and write up how it works.

The agent is told the goal behind the task, and the task counts towards that goal on the Goals page.

**Check on progress**

> What is the team working on in Reverse Works right now?

> Show me the thread on task T-3.

**Steer a task that is running**

> Add a comment on T-3: skip the installer, only do the main program.

The agent on that task is woken with your comment and carries on from where it was.

**Accept or send back finished work**

> Mark T-3 as done.

> T-3 is not right: the rebuilt program does not start. Put it back in progress and tell the Rebuilder.

**Quick one-off helpers, no company needed**

> Start a Kimi worker to review this file and tell me what it finds.

> Start three workers, one per folder in /path/to/project, each to list what is in its folder, and wait for all of them.

These are not tasks on the board; they are single runs that show under your session on the Runs page.

**See what there is**

> Which companies, goals and agents do I have?

The session has these tools:

| Tool | Does |
| --- | --- |
| `task_create`, `task_update`, `task_get`, `task_list` | Put work on the board for the team, comment on it, follow it. The session is told when a task it created is finished, in review or blocked. |
| `worker_start`, `worker_wait`, `worker_output`, `worker_stop`, `worker_list` | Quick one-off workers without a task: a tool plus a prompt, or any shell command. |
| `goal_list`, `goal_create` | See and add goals. |
| `company_use` | Switch this session to another company. |

Whatever a session starts shows up on the Crew page under that session.

Adding agents, projects and routines is done on the Crew page.

## Goals and projects

**Crew → Goals → New goal.** A goal says what you are trying to achieve. A goal can sit under a bigger goal.

- When you create a task, choose a goal or project under **It is for**. The agent is then told why the task matters, all the way up the chain of goals.
- A **project** belongs to a goal and can have a folder. Tasks in the project run in that folder.
- The Goals page shows how many of each goal's tasks are done.

## Routines

**Crew → Routines.** A routine gives the same task to an agent again and again:

- every so many minutes, or every day at a set time
- **Run now** makes one straight away
- **Turn off** pauses it without deleting it
- a round is skipped while the task from the last round is still being worked on

## Costs and budgets

- Claude reports its own cost, which is used as it is.
- For an agent that runs on `dsh` or `codex`, enter the **token price** of its model (dollars per million input, cached input and output tokens) and the cost of each run is worked out from the tokens it used. Leave the prices empty for a free local model.
- Kimi and Grok do not report tokens or cost, so their runs show no cost.
- Set a **monthly budget** on an agent and it is paused when it gets there. Raise the budget or press Resume to let it carry on.

## Companies

The picker next to the page title switches company; choose **New company…** to add one. Each company has its own agents, tasks, goals, routines and runs. Sessions start in "Main".

**Delete company** (next to the picker) removes the company you are looking at, after asking once. Anything it has running is stopped. Its files are moved to `~/.dsh/state/crew/companies/.deleted/` rather than destroyed, so a mistake can be undone by hand. "Main" cannot be deleted.

## What an agent can do while it works

Inside an agent's run these shell commands are available. Agents are told about them; you do not need to type them.

    crew comment "progress note"
    crew status done|in_review|blocked --note "why"
    crew task new --to Builder "title" --body "details"    # hand a subtask to a report
    crew task show T-3        crew tasks        crew goals
    crew ask "question for the owner"                      # shows in your Inbox
    crew run kimi "one-off helper task"                    # a helper under this run

For Claude agents the add-on allows the `crew` command by default; add your own permission flags under "Extra flags" if the agent needs more.

## Safety rails

- One run per task at a time.
- Agents that keep waking each other stop after 12 runs without a word from you; the task goes to blocked.
- A budget pauses the agent, and the task says why.
- Each run gets its own pass for the `crew` command. It lets the run speak only as itself and stops working when the run ends.
- The Crew page's data sits behind the same sign-in as the rest of DSH.

Agents run as you, on your machine, with whatever permissions their tool gives them. Treat them as you would any agent with a shell.

## If something does not work

| What you see | What to do |
| --- | --- |
| No **Crew** in the sidebar | Restart DSH after running `add-to-web.sh`, then refresh the page. |
| A task sits there and nothing starts | Open the task: it says why. Most often the agent has nothing under **Runs on**, is paused, or has reached its budget. |
| A `claude`, `kimi`, `grok` or `codex` agent fails at once | Run that tool by hand in a terminal to check it is installed and signed in. |
| A `dsh` agent fails with an unknown model | Open the agent on the Org page and pick the model again from the list. |

## Where things are kept

`~/.dsh/state/crew/`: `team.json` (agents), `board.json` (tasks, goals, routines, questions), `workers.json` (runs), and one activity log per run in `logs/`. Other companies are in `companies/<name>/` with the same files.

## Not included

Step-by-step activity for Grok (it shows plain output).

## Codex: not yet proven

Codex support is written from OpenAI's documentation for `codex exec --json` and has not been run against a real Codex account. Two things to expect:

- Codex runs in a sandbox. For an agent to change files, and to use the `crew` command (which talks to DSH on this machine), it will probably need sandbox flags under **Extra flags**, for example `--sandbox workspace-write`. Check Codex's own documentation for what your version needs.
- If a Codex agent misbehaves, please open an issue with what the run showed.

## Licence

MIT.
