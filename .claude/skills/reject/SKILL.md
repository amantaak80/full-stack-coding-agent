---
name: reject
description: Send merged work back to the team with your reason. The winning junior fixes it, then senior and CTO review again.
argument-hint: <ID> <what is wrong>
disable-model-invocation: true
---

The person typed this command for: $ARGUMENTS

A hook has already recorded the reason and opened a new branch. Continue the ticket with the loop described in `.claude/skills/ticket/SKILL.md`, starting with `python3 .claude/team/team.py next <ID>`.
