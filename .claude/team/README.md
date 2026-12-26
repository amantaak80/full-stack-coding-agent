# The agent team

Seven agents work on a ticket in Claude Code. You approve at three points. Nothing passes those points without you.

| Step | Who | What happens |
|---|---|---|
| 1 | `junior-a`, `junior-b` | Each plans the ticket, questions the other's plan, answers, then builds a full solution on their own branch |
| 2 | `senior` | Compares both, sends work back or picks one |
| 3 | `cto` | Checks design, database, caching, latency, limits, security. Sends it back through the senior, or approves |
| 4 | `team.py` | Tests the approved code together with the newest main branch, then merges it. If that fails, nothing is merged and it goes back to the junior |
| **5** | **You** | Look at the UI. `/approve-ui` or `/reject` |
| 6 | `qa-a`, `qa-b` | Test every case in two browsers: desktop Chrome, and an emulated iPhone in WebKit. A failure goes back to the junior whose code was chosen |
| **7** | **You** | Your own test. `/approve-qa` or `/reject` |
| 8 | `devops` | On your `/release`: CI/CD, Docker, changelog, release notes, feature list, rollback plan |
| **9** | **You** | `/approve-release` merges to the production branch |

## Commands

| You type | What it does |
|---|---|
| `/team-setup` | Once per repository: finds branches, install commands, checks and the app URL |
| `/ticket SHOP-12 <text>` | Starts a ticket from typed text or a file. Also continues one that was interrupted |
| `/approve-ui SHOP-12` | Your UI review is fine. QA starts |
| `/approve-qa SHOP-12` | Your final test is fine. Ready for release |
| `/reject SHOP-12 <what is wrong>` | Sends it back with your reason |
| `/retry SHOP-12 <decision>` | Settles a disagreement after too many review rounds |
| `/release v1.0.0` | DevOps prepares a release from everything you signed off |
| `/approve-release v1.0.0` | Merges to production |
| `/team-status` | What is waiting for you, and what is running |

## Install

You need Python 3.9 or newer, git and Node.js.

- **Another repository:** `python3 install.py /path/to/repo`, commit the new files, open Claude Code there and type `/team-setup`. `--update` replaces an older version and keeps your `config.json`.
- **QA browsers, once per computer:** Google Chrome, and `npx @playwright/mcp@latest install-browser webkit`.
- **GitHub:** install the `gh` command and run `gh auth login`. Then set `"merge_mode": "pr"` in `config.json`. Work then goes through pull requests, waits for CI, and the CTO reads CodeRabbit's comments.
- **Jira or Linear, later:** `claude mcp add --transport http atlassian https://mcp.atlassian.com/v2/mcp` or `claude mcp add --transport http linear-server https://mcp.linear.app/mcp`, then `/mcp` to sign in. After that `/ticket SHOP-12` can read the ticket itself.

## How the rules hold

- `team.py` keeps each ticket's stage in `.team/state/` and refuses any step whose earlier work is missing.
- An approval belongs to one exact commit. If the code changes afterwards, it must be reviewed again.
- `.claude/hooks/human_gate.py` records your approval. It is set to run only when you type the command.
- `.claude/hooks/guard.py` stops agents from pushing, merging, editing each other's work or giving somebody else's verdict.

These rules stop mistakes and shortcuts. They are not a security boundary. On GitHub, also protect the main and production branches: require a pull request and passing checks.

## Good to know

- Claude Code asks before it runs commands that you have not allowed yet, so the first ticket has more prompts. You decide which ones to allow for good. `/team-setup` suggests a list and shows it to you first.
- Every ticket is built twice and reviewed by two stronger models, so it uses much more of your Claude plan than one agent would.
- Plans, reviews and test reports are in `.team/runs/<ticket>/`. `.team/` is not committed, so it stays on the computer where the ticket ran.
- A release ships everything on main. `/release` refuses while a merged ticket is not signed off, and lists commits that did not come from this team.
- Change an agent by editing its file in `.claude/agents/`. Change the model on the `model:` line, and the review limits in `config.json`.
