---
name: team-setup
description: Set up the agent team for this repository. Finds your branches, install commands, checks and app URL.
disable-model-invocation: true
---

Fill in `.claude/team/config.json` for this repository. Read before you ask.

1. **Branches:** from the remote and the CI files, find the branch where approved work lands (`integration_branch`) and the one that deploys to production (`production_branch`). `merge_mode` is `pr` when there is a GitHub remote and `gh auth status` works, otherwise `local`.
2. **setup:** commands that make a fresh git worktree ready, run from its root, for example `npm ci` and creating a Python environment. Worktrees do not contain ignored files, so `.env` files are missing there. Prefer test settings that need none. If one is needed, tell the person which.
3. **checks:** a list of `{"name", "cmd", "cwd"}` from the existing scripts: typecheck, lint, unit tests, Django tests, a check that generated OpenAPI types are up to date, build. Use only commands that exist.
4. **app:** the staging URL, or a local URL with the `start` commands.
5. Prove it: run every setup and check command once in a temporary worktree under `.team/`, then remove it. Fix the config, not the repository, when one fails. A check that already fails on main must be reported to the person.
6. Offer to add the check and setup commands to `permissions.allow` in `.claude/settings.json`, so that the team stops less often. Show the exact lines, and add only those the person says yes to.
7. If there is no `CLAUDE.md`, offer to write a short one with the project's structure and conventions. All agents read it.
8. If the branches are not protected on GitHub, tell the person. Recommend required pull requests and required checks on both, because the local guard is not a security boundary.

End with a short summary of the values and the next command: `/ticket`.
