---
name: retry
description: Give the team your decision after it got stuck in review, and let it continue.
argument-hint: <ID> <your decision or guidance>
disable-model-invocation: true
---

The person typed this command for: $ARGUMENTS

A hook has already saved the guidance in the run folder. It outranks both sides of the disagreement. Continue the ticket with the loop described in `.claude/skills/ticket/SKILL.md`, and name the guidance file in every prompt.
