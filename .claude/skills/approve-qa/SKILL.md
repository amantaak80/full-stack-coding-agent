---
name: approve-qa
description: You have done your own test after QA. Marks the ticket ready for release.
argument-hint: <ID>
disable-model-invocation: true
---

The person typed this command for: $ARGUMENTS

A hook has already recorded it. Run `python3 .claude/team/team.py status` and tell the person which tickets are ready for release, which are still open on main, and that `/release <version>` starts the release. Suggest a version from the latest tag: patch for fixes, minor for features. Do not start the release.
