---
name: approve-release
description: Final go. Merges the prepared release into the production branch, which deploys it.
argument-hint: <version>
disable-model-invocation: true
---

The person typed this command for: $ARGUMENTS

A hook has already recorded the approval for the exact commit that was submitted. Run `python3 .claude/team/team.py release-merge <version>`.

If it refuses, tell the person why and stop. Do not merge in any other way. When it succeeds, report the merge, the tag, the pull request that brings the release files back to main if there is one, and the checks to do after the deploy from `docs/releases/<version>.md`.
