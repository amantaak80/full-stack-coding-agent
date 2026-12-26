---
name: release
description: Ask the DevOps agent to prepare a production release from everything you have signed off. Nothing is merged to production yet.
argument-hint: <version, for example v1.4.0>
disable-model-invocation: true
---

The person wants to release: $ARGUMENTS

1. Run `python3 .claude/team/team.py release-start <version>`. If it refuses, tell the person why and stop. If the release exists and is still `preparing`, continue it.
2. Start the `devops` agent with the version, the release worktree path, the ticket ids and their run folders, the `outside_team` commits, and the names of the main and production branches.
3. When the stage is `human_release`, look at `git diff --stat <main branch>...release/<version>`. If devops changed anything the app runs on (application code, settings, dependencies), nobody has reviewed that yet. Start `cto` to review that difference and write `.team/runs/<version>/review-cto-release.md`. It gives no `team.py` verdict here. If it finds a blocking issue, give the review to `devops`, which fixes it and submits again.
4. Then show the person: the feature list, `outside_team` commits that nobody on this team reviewed, migrations and new environment variables, what the CTO said about devops's own changes, what could not be verified, the rollback, and the pull request link.
5. End with the command `/approve-release <version>`, and say that it merges to production, which deploys. Then stop.
