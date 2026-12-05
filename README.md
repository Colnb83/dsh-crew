# dsh-crew

A DeepSeek Harness add-on that gives DSH a team of agents, the way Paperclip has one:

- **Org chart.** Named agents, each with a role, a boss, the CLI it runs on (Claude, Kimi, Grok), standing instructions and an optional monthly budget.
- **Tasks with threads.** Give a task to an agent. It starts on it right away. Everything said about the task stays on its thread.
- **Delegation.** An agent hands subtasks to the agents that report to it, and is woken when they finish. Results travel back up the chart.
- **Talk to agents.** Comment on a task and the agent is woken with what you wrote. It carries on in the same CLI session, so it remembers.
- **Inbox.** What needs you: questions from agents (approve or deny), work ready to check, stuck tasks, paused agents.
- **Costs and budgets.** Spend per agent this month (from the CLIs that report cost; Claude does). An agent that reaches its budget is paused.
- **Live runs.** Every run of every agent and worker, as a tree, with live activity and a Stop button.

All of it is a **Crew** entry in the DSH sidebar.

## Try it

A separate copy of DSH with the add-on, which does not touch your normal one:

    dsh --profile crew --host 127.0.0.1 --port 3084

Open the URL it prints, then click **Crew**.

## Add it to your normal DSH

    ~/dsh-crew/add-to-web.sh          # then restart DSH
    ~/dsh-crew/add-to-web.sh --remove # to undo

## Using it from the page

1. **Org → Add agent.** Name, role, who it reports to, which CLI. Model and flags are optional and passed through unchanged.
2. **Tasks → New task.** Title, details, who gets it.
3. Watch the thread. Comment to steer. **Accept as done** when you are happy.
4. **Inbox** shows anything waiting for you.

## Using it from a DSH session (the lead)

Every session gets these tools:

| Tool | Does |
| --- | --- |
| `task_create`, `task_update`, `task_get`, `task_list` | Put work on the board for the team, comment on it, follow it. The session is told when a task it created is finished, in review or blocked. |
| `worker_start`, `worker_wait`, `worker_output`, `worker_stop`, `worker_list` | Quick one-off workers without a task: a CLI plus a prompt, or any shell command. |

## What an agent can do while it works

Inside an agent's run these shell commands are available:

    crew comment "progress note"
    crew status done|in_review|blocked --note "why"
    crew task new --to Builder "title" --body "details"    # hand a subtask to a report
    crew task show T-3        crew tasks
    crew ask "question for the owner"                      # shows in your Inbox
    crew run kimi "one-off helper task"                    # a helper under this run

For Claude agents the add-on allows the `crew` command by default; add your own permission flags under "Extra flags" if the agent needs more.

## Goals, projects, routines and companies

- **Goals.** Say what you are trying to achieve; a goal can sit under a bigger goal. Link a task (or a project) to a goal and the agent is told why its work matters, all the way up the chain. The Goals page shows how many of each goal's tasks are done.
- **Projects.** A project belongs to a goal and can have a folder. Tasks in the project run in that folder.
- **Routines.** The same task given to an agent on a schedule: every N minutes, or every day at a time. A round is skipped while the last round's task is still being worked on. "Run now" makes one straight away.
- **Companies.** The picker next to the page title switches between companies. Each has its own team, tasks, goals, routines and runs. A DSH session starts in "Main" and can switch with the `company_use` tool.
- **DSH itself as an agent.** Pick `dsh` as what an agent runs on and it works on any model your DSH knows, including a local one that costs nothing. Leave the model empty for your DSH default, or write `provider:model`.

## Safety rails

- One run per task at a time.
- Agents that keep waking each other stop after 12 runs without a word from you; the task goes to blocked.
- A budget pauses the agent, and the task says why.
- The Crew page's data sits behind the same sign-in as the rest of DSH.

## Where things are kept

`~/.dsh/state/crew/`: `team.json`, `board.json` (tasks and questions), `workers.json` (runs), and one activity log per run in `logs/`.

## Not included

Step-by-step activity for Grok (it shows plain output).
