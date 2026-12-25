---
name: approve-ui
description: You have checked the feature on main. Records your approval and starts both QA agents.
argument-hint: <ID>
disable-model-invocation: true
---

The person typed this command for: $ARGUMENTS

A hook has already recorded the approval. Confirm with `python3 .claude/team/team.py next <ID>` that the stage is `qa`. If it is not, tell the person what it says and stop.

1. Read `app` in `.claude/team/config.json`. If the URL is local and does not answer, start the app with the `start` commands in the background. If it still does not answer, stop and tell the person.
2. Start `qa-a` and ask it to only write `test-cases.md`. Give it the ticket id, run folder, attempt number and the app URL.
3. Start `qa-a` and `qa-b` in the same message to run every case. Give both the same details. They use separate browsers but share one database, so tell each to prefix its test data with its own name.
4. If QA fails, the ticket goes back to the junior automatically. Continue with the loop described in `.claude/skills/ticket/SKILL.md`, and tell the person what failed.
5. If both pass, tell the person: **"Testing is done, we can move forward."** Add the number of cases by type, anything unstable or not run, and links to both reports. End with the commands `/approve-qa <ID>` and `/reject <ID> <what is wrong>`. Then stop.

Stop only the app processes that you started.
