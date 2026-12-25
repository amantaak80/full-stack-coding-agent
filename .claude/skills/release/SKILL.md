---
name: release
description: Ask the DevOps agent to prepare a production release from everything you have signed off. Nothing is merged to production yet.
argument-hint: <version, for example v1.4.0>
disable-model-invocation: true
---

The person wants to release: $ARGUMENTS

1. Run `python3 .claude/team/team.py release-start <version>`. If it refuses, tell the person why and stop. If the release exists and is still `preparing`, continue it.
2. Start the `devops` agent with the version, the release worktree path, the ticket ids and their run folders, the `outside_team` commits, and the names of the main and production branches.
3. When the stage is `human_release`, show the person: the feature list, `outside_team` commits that nobody on this team reviewed, migrations and new environment variables, what could not be verified, the rollback, and the pull request link.
4. End with the command `/approve-release <version>`, and say that it merges to production, which deploys. Then stop.
