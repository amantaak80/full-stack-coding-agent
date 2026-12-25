#!/usr/bin/env python3
"""Runs before every shell command and file edit. Blocks the shortcuts around the gates.

This stops mistakes and shortcuts. It is not a security boundary: protect the
main and production branches on GitHub as well.
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "team"))
import team  # noqa: E402

READ_ONLY = {"senior", "cto", "qa-a", "qa-b"}
GIT = r"\bgit\b(?:\s+-[cC]\s+\S+|\s+--?[\w-]+(?:=\S+)?)*\s+"


def bash(cmd, who, cwd, cfg):
    protected = [cfg["integration_branch"], cfg["production_branch"]]
    names = "|".join(map(re.escape, protected))
    if re.search(r"human_gate|\.team/state|disableAllHooks", cmd):
        return "Approvals and ticket state are recorded by the person's own commands, not from the shell."
    if re.search(r"\bteam\.py\b", cmd):
        for by in re.findall(r"--by[ =]+['\"]?([\w-]+)", cmd):
            if by != who:
                return "'--by %s' may only be used by the %s agent itself. Run that agent." % (by, by)
        if who in team.AGENTS and re.search(r"team\.py['\"]?\s+(start|open-pr|merge|release-start|release-merge)\b", cmd):
            return "Only the main session starts, opens or merges work."
    if re.search(r"\bgh\s+pr\s+merge\b|\bgh\s+api\b.*(/merges?\b|mergePullRequest|enablePullRequestAutoMerge)", cmd, re.S):
        return "Merging goes through team.py merge or team.py release-merge, which check the approvals."
    push = re.search(GIT + r"push\b([^;&|\n]*)", cmd)
    if push:
        rest = push.group(1)
        if who in team.AGENTS:
            return "Team agents do not push. team.py pushes when the step is approved."
        if re.search(r"(^|\s)(-f|--force\S*|--mirror|--all)\b|\s\+\S", rest):
            return "Force pushes and pushes of every branch are blocked in this repository."
        if re.search(r"(^|[\s:/'\"])(%s)(['\"]|\s|$)" % names, rest):
            return "Pushing to %s goes through the team flow." % " or ".join(protected)
        if len([w for w in rest.split() if not w.startswith("-")]) < 2 or "HEAD" in rest:
            p = subprocess.run(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=cwd, stdout=subprocess.PIPE,
                               stderr=subprocess.DEVNULL, text=True)
            if p.stdout.strip() in protected:
                return "You are on %s. Push a feature branch instead." % p.stdout.strip()
    if who in team.AGENTS and re.search(GIT + r"(checkout|switch|merge|rebase|worktree|update-ref|branch\s+-\S*[fDd])\b", cmd):
        return "Team agents stay on the branch they were given."
    return None


def edit(path, who, cwd, root):
    p = Path(os.path.realpath(os.path.join(cwd, path)))
    root = Path(os.path.realpath(str(root)))
    try:
        rel = p.relative_to(root).as_posix()
    except ValueError:
        return "Team agents only edit files in this repository." if who in team.AGENTS else None
    if rel.startswith(".team/state/"):
        return "Ticket state is written by team.py only."
    if who not in team.AGENTS:
        return None
    if rel.startswith(".team/runs/"):
        return None
    if who in READ_ONLY:
        return "%s reviews and reports. It writes only in .team/runs/, never in the code." % who
    m = re.match(r"\.team/worktrees/([^/]+)/(.*)", rel)
    mine = m and (m.group(1).startswith("release-") if who == "devops" else m.group(1).endswith("-" + who))
    if not mine:
        return "%s may only edit its own worktree." % who
    if re.match(r"\.claude/(hooks|team|agents|skills|settings)", m.group(2)):
        return "Agents do not edit the team's own rules."
    return None


def main():
    e = json.load(sys.stdin)
    inp, who = e.get("tool_input", {}), e.get("agent_type", "")
    cwd = e.get("cwd") or os.getcwd()
    root = team.find_root(os.environ.get("CLAUDE_PROJECT_DIR") or cwd)
    if e.get("tool_name") == "Bash":
        cfg = json.loads((root / ".claude/team/config.json").read_text())
        why = bash(inp.get("command", ""), who, cwd, cfg)
    else:
        why = edit(inp.get("file_path") or inp.get("notebook_path") or "", who, cwd, root)
    if why:
        print("Blocked by the team rules: " + why, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as err:
        print("Team guard could not check this, so it was blocked: %s" % err, file=sys.stderr)
        sys.exit(2)
