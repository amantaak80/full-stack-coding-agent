#!/usr/bin/env python3
"""State machine for the agent team. Every hand-off goes through this file.

Agents ask it to move a ticket forward; it refuses when the work before that
step is missing. Human approvals are NOT available here: they are recorded only
by .claude/hooks/human_gate.py, which runs when a person types the command.
Standard library only, Python 3.9+.
"""
import argparse
import contextlib
import fcntl
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

LANES = {"a": "junior-a", "b": "junior-b"}
AGENTS = ["junior-a", "junior-b", "senior", "cto", "qa-a", "qa-b", "devops"]
PLAN_STEPS = ["plan", "questions", "answers"]


class TeamError(Exception):
    pass


def run(args, cwd=None, ok=False):
    p = subprocess.run(args, cwd=str(cwd) if cwd else None, text=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if p.returncode and not ok:
        raise TeamError("%s failed:\n%s" % (" ".join(map(str, args)), (p.stderr or p.stdout).strip()))
    return p


def git(*args, **kw):
    return run(["git"] + list(args), **kw).stdout.strip()


def find_root(start=None):
    """The main checkout, even when called from inside a worktree."""
    common = git("rev-parse", "--path-format=absolute", "--git-common-dir", cwd=start or os.getcwd())
    return Path(common).parent


class Team:
    def __init__(self, root=None):
        self.root = Path(root) if root else find_root()
        self.dir = self.root / ".team"
        self.cfg = json.loads((self.root / ".claude/team/config.json").read_text())
        self.main = self.cfg["integration_branch"]
        self.prod = self.cfg["production_branch"]

    # ---------- storage ----------
    def state_file(self, kind, key):
        return self.dir / "state" / kind / (key + ".json")

    def load(self, key, kind="tickets"):
        f = self.state_file(kind, valid_id(key))
        if not f.exists():
            raise TeamError("No %s called %s. Known: %s" % (kind[:-1], key, ", ".join(self.keys(kind)) or "none"))
        return json.loads(f.read_text())

    def save(self, s, kind="tickets", note=""):
        s["history"].append({"at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                             "stage": s["stage"], "note": note})
        f = self.state_file(kind, s["id"])
        f.parent.mkdir(parents=True, exist_ok=True)
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(s, indent=2))
        os.replace(str(tmp), str(f))

    @contextlib.contextmanager
    def lock(self):
        """Two agents often finish at the same moment. Without this, one result overwrites the other."""
        self.dir.mkdir(exist_ok=True)
        with open(str(self.dir / "lock"), "w") as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            yield

    def keys(self, kind="tickets"):
        d = self.dir / "state" / kind
        return sorted(p.stem for p in d.glob("*.json")) if d.exists() else []

    def runs(self, key):
        return self.dir / "runs" / key

    def need_file(self, key, name):
        f = self.runs(key) / name
        if not f.exists() or len(f.read_text().strip()) < 40:
            raise TeamError("Write %s first (it is missing or nearly empty)." % f)
        return f

    def expect(self, s, *stages):
        if s["stage"] not in stages:
            raise TeamError("%s is at stage '%s'; this step needs '%s'." % (s["id"], s["stage"], "' or '".join(stages)))

    # ---------- git ----------
    def has_remote(self):
        return "origin" in git("remote", cwd=self.root).split()

    def pr_mode(self):
        return self.cfg["merge_mode"] == "pr"

    def base(self, branch):
        if self.has_remote():
            run(["git", "fetch", "-q", "origin", branch], cwd=self.root, ok=not self.pr_mode())
            if run(["git", "rev-parse", "-q", "--verify", "origin/" + branch], cwd=self.root, ok=True).returncode == 0 \
                    and self.pr_mode():
                return "origin/" + branch
        return branch

    def head(self, path):
        return git("rev-parse", "HEAD", cwd=path)

    def clean(self, path):
        if git("status", "--porcelain", cwd=path):
            raise TeamError("There is uncommitted work in %s. Commit it first." % path)

    def add_worktree(self, path, branch, base):
        path.parent.mkdir(parents=True, exist_ok=True)
        git("worktree", "add", "-q", "-b", branch, str(path), base, cwd=self.root)
        self.setup(path)

    def setup(self, path):
        for cmd in self.cfg.get("setup", []):
            p = subprocess.run(cmd, shell=True, cwd=str(path), text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            if p.returncode:
                raise TeamError("Setup command failed in %s: %s\n%s" % (path, cmd, p.stdout[-3000:]))

    def drop_worktrees(self, s):
        for lane in s["lanes"].values():
            if Path(lane["path"]).exists():
                run(["git", "worktree", "remove", "--force", lane["path"]], cwd=self.root, ok=True)

    def new_lanes(self, s, lanes):
        base = self.base(self.main)
        s["base_sha"] = git("rev-parse", base, cwd=self.root)
        s["lanes"] = {}
        for l in lanes:
            name = "%s-r%d-%s" % (s["id"], s["attempt"], LANES[l])
            path = self.dir / "worktrees" / name
            branch = "team/%s/r%d-%s" % (s["id"], s["attempt"], LANES[l])
            if path.exists() or run(["git", "rev-parse", "-q", "--verify", branch], cwd=self.root, ok=True).returncode == 0:
                raise TeamError("%s or branch %s already exists." % (path, branch))
            self.add_worktree(path, branch, base)
            s["lanes"][l] = {"path": str(path), "branch": branch, "checks": None}
        s["open_lanes"] = list(lanes)

    def run_checks(self, path):
        self.clean(path)
        checks = self.cfg.get("checks", [])
        if not checks:
            raise TeamError("No checks are configured. Type /team-setup so typecheck, lint and tests are filled in.")
        sha, results = self.head(path), []
        for c in checks:
            try:
                p = subprocess.run(c["cmd"], shell=True, cwd=str(Path(path) / c.get("cwd", ".")), text=True,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                   timeout=self.cfg.get("check_timeout_seconds", 1200))
                ok, out = p.returncode == 0, p.stdout
            except subprocess.TimeoutExpired:
                ok, out = False, "timed out"
            results.append({"name": c["name"], "ok": ok, "tail": "" if ok else out[-2500:]})
        return {"sha": sha, "ok": all(r["ok"] for r in results), "results": results}

    # ---------- ticket flow ----------
    def start(self, key, text):
        valid_id(key)
        if self.state_file("tickets", key).exists():
            raise TeamError("%s already exists. Use: team.py next %s" % (key, key))
        if len(text.strip()) < 20:
            raise TeamError("The ticket text is empty or too short.")
        s = {"id": key, "stage": "planning", "attempt": 1, "plan_done": {p: [] for p in PLAN_STEPS},
             "senior_rounds": 0, "cto_rounds": 0, "feedback": [], "merge_shas": [], "winner": None, "approved_sha": None, "pr": None,
             "merge_sha": None, "qa": {}, "human": {}, "history": []}
        self.reset_limits(s)
        self.new_lanes(s, ["a", "b"])
        self.runs(key).mkdir(parents=True, exist_ok=True)
        (self.runs(key) / "ticket.md").write_text(text)
        self.save(s, note="ticket started")
        return s

    def reset_limits(self, s):
        """Round numbers only go up, because they name the review files; the limits move instead."""
        s["senior_limit"] = s["senior_rounds"] + self.cfg["max_senior_rounds"]
        s["cto_limit"] = s["cto_rounds"] + self.cfg["max_cto_rounds"]

    def submit(self, key, by, step):
        checks = None
        if step == "build" and by in LANES.values():
            s = self.load(key)
            if s["stage"] == "building" and by[-1] in s["open_lanes"]:
                checks = self.run_checks(s["lanes"][by[-1]]["path"])  # slow, so outside the lock
        with self.lock():
            return self._submit(key, by, step, checks)

    def _submit(self, key, by, step, checks):
        s = self.load(key)
        if by in LANES.values():
            lane = by[-1]
            if step in PLAN_STEPS:
                self.expect(s, "planning")
                before = PLAN_STEPS[:PLAN_STEPS.index(step)]
                for b in before:
                    if len(s["plan_done"][b]) < 2:
                        raise TeamError("Both juniors must submit '%s' before '%s'." % (b, step))
                self.need_file(key, "%s-%s.md" % (step, by))
                if lane not in s["plan_done"][step]:
                    s["plan_done"][step].append(lane)
                if all(len(s["plan_done"][p]) == 2 for p in PLAN_STEPS):
                    s["stage"] = "building"
            elif step == "build":
                self.expect(s, "building")
                if lane not in s["open_lanes"]:
                    raise TeamError("%s has nothing open to build." % by)
                info = s["lanes"][lane]
                if self.head(info["path"]) == s["base_sha"]:
                    raise TeamError("No commits on %s yet." % info["branch"])
                if not checks or checks["sha"] != self.head(info["path"]):
                    raise TeamError("The code changed while its checks ran. Submit again.")
                info["checks"] = checks
                if not checks["ok"]:
                    self.save(s, note="%s checks failed" % by)
                    raise TeamError("Checks failed, not handed to the senior:\n" + show_checks(checks))
                s["open_lanes"].remove(lane)
                if not s["open_lanes"]:
                    s["stage"] = "senior_review"
            else:
                raise TeamError("Unknown step for a junior: " + step)
        elif by == "senior" and step == "brief":
            self.expect(s, "senior_triage")
            self.need_file(key, "brief-%d.md" % s["cto_rounds"])
            s["open_lanes"], s["stage"] = [s["winner"]], "building"
            s["feedback"] = ["brief-%d.md" % s["cto_rounds"]] + [f for f in s["feedback"] if f.startswith("guidance")]
        else:
            raise TeamError("%s cannot submit '%s'." % (by, step))
        self.save(s, note="%s submitted %s" % (by, step))
        return s

    def verdict(self, key, by, result, winner=None):
        with self.lock():
            return self._verdict(key, by, result, winner)

    def _verdict(self, key, by, result, winner=None):
        s = self.load(key)
        if by == "senior":
            self.expect(s, "senior_review")
            n = s["senior_rounds"] + 1
            self.need_file(key, "review-senior-%d.md" % n)
            if result not in ("approve", "changes"):
                raise TeamError("Senior result is approve or changes.")
            if winner and winner not in s["lanes"]:
                raise TeamError("Unknown lane " + winner)
            if result == "approve":
                winner = winner or s["winner"]
                if not winner:
                    raise TeamError("Approving needs --winner a or --winner b.")
                info = s["lanes"][winner]
                self.clean(info["path"])
                sha = self.head(info["path"])
                if not info["checks"] or not info["checks"]["ok"] or info["checks"]["sha"] != sha:
                    raise TeamError("The code changed after its checks ran, so it cannot be approved.")
                s.update(winner=winner, approved_sha=sha, stage="cto_review")
            else:
                s["open_lanes"] = [winner] if winner else ([s["winner"]] if s["winner"] else list(s["lanes"]))
                s["stage"] = "building"
                s["feedback"] = ["review-senior-%d.md" % n]
            s["senior_rounds"] = n
            if result == "changes" and n >= s["senior_limit"]:
                self.escalate(s)
        elif by == "cto":
            self.expect(s, "cto_review")
            n = s["cto_rounds"] + 1
            self.need_file(key, "review-cto-%d.md" % n)
            if result == "approve":
                if self.head(s["lanes"][s["winner"]]["path"]) != s["approved_sha"]:
                    raise TeamError("The code changed after the senior approved it.")
                s["stage"] = "ready_to_merge"
            elif result == "changes":
                s.update(stage="senior_triage", approved_sha=None,
                         senior_limit=s["senior_rounds"] + self.cfg["max_senior_rounds"])
            else:
                raise TeamError("CTO result is approve or changes.")
            s["cto_rounds"] = n
            if result == "changes" and n >= s["cto_limit"]:
                self.escalate(s)
        elif by in ("qa-a", "qa-b"):
            self.expect(s, "qa")
            self.need_file(key, "test-cases.md")
            self.need_file(key, "report-%s-%d.md" % (by, s["attempt"]))
            if result not in ("pass", "fail"):
                raise TeamError("QA result is pass or fail.")
            s["qa"][by] = result
            if len(s["qa"]) == 2:
                if set(s["qa"].values()) == {"pass"}:
                    s["stage"] = "human_qa"
                else:
                    self.save(s, note="%s verdict: %s" % (by, result))
                    bad = [q for q, r in s["qa"].items() if r == "fail"]
                    return self.rework(s, "QA failed. Read: " + ", ".join(
                        str(self.runs(key) / ("report-%s-%d.md" % (q, s["attempt"]))) for q in bad))
        else:
            raise TeamError("%s gives no verdicts." % by)
        self.save(s, note="%s verdict: %s" % (by, result))
        return s

    def escalate(self, s):
        s["escalated_from"], s["stage"] = s["stage"], "escalated"

    def rework(self, s, reason):
        """Merged code was rejected: the winning junior fixes it on a fresh branch from main."""
        lane = s["winner"]
        self.drop_worktrees(s)
        s["attempt"] += 1
        s.update(approved_sha=None, pr=None, merge_sha=None, qa={}, human={}, stage="building",
                 feedback=["rework-%d.md" % s["attempt"]])
        self.reset_limits(s)
        self.new_lanes(s, [lane])
        (self.runs(s["id"]) / ("rework-%d.md" % s["attempt"])).write_text("# Why this came back\n\n%s\n" % reason)
        self.save(s, note="rework: " + reason[:200])
        return s

    def open_pr(self, key):
        s = self.load(key)
        self.expect(s, "cto_review", "ready_to_merge")
        info = s["lanes"][s["winner"]]
        if not self.pr_mode():
            return s
        git("push", "-q", "-u", "origin", info["branch"], cwd=info["path"])
        if not s["pr"]:
            title = next((l.strip("# ").strip() for l in (self.runs(key) / "ticket.md").read_text().splitlines()
                          if l.strip("# ").strip()), key)
            body = "Ticket %s\n\nBuilt by %s, approved by the senior agent. CTO review pending." % (key, LANES[s["winner"]])
            s["pr"] = run(["gh", "pr", "create", "--base", self.main, "--head", info["branch"], "--title",
                           ("%s: %s" % (key, title))[:120], "--body", body], cwd=info["path"]).stdout.strip().splitlines()[-1]
        self.save(s, note="pull request " + s["pr"])
        return s

    def merge(self, key):
        s = self.load(key)
        self.expect(s, "ready_to_merge")
        info = s["lanes"][s["winner"]]
        self.clean(info["path"])
        if self.head(info["path"]) != s["approved_sha"]:
            raise TeamError("The code changed after approval. It must be reviewed again.")
        if self.pr_mode():
            s = self.open_pr(key)
        else:
            self.checkout_ready(self.main)  # before the slow checks, not after them
        msg = "%s (approved by senior and CTO)" % key
        base = git("rev-parse", self.base(self.main), cwd=self.root)
        combined, checks = self.check_combined(info, base, msg)
        if not checks["ok"]:
            return self.combined_failed(s, combined, checks)
        if self.pr_mode():
            s["merge_sha"] = self.merge_pr(s["pr"], s["approved_sha"], "--squash", base)
        else:
            s["merge_sha"] = self.merge_local(self.main, combined, msg, tested=True)
        s["merge_shas"].append(s["merge_sha"])
        s["stage"] = "human_ui"
        self.drop_worktrees(s)
        self.save(s, note="merged into " + self.main)
        return s

    def check_combined(self, info, base, msg):
        """Merge the approved code with the newest main in the ticket's worktree and test the result.

        Returns the merge commit and its checks. Main itself is not touched."""
        path, approved = info["path"], self.head(info["path"])
        git("checkout", "-q", "--detach", base, cwd=path)
        try:
            p = run(["git", "merge", "--no-ff", "-m", msg, approved], cwd=path, ok=True)
            if p.returncode:
                run(["git", "merge", "--abort"], cwd=path, ok=True)
                raise TeamError("Merge conflict with %s:\n%s" % (self.main, p.stdout + p.stderr))
            combined = self.head(path)
            if git("rev-parse", combined + "^{tree}", cwd=path) == git("rev-parse", approved + "^{tree}", cwd=path):
                return combined, {"sha": combined, "ok": True, "results": []}  # these exact files already passed
            self.setup(path)  # main may have brought new dependencies
            return combined, self.run_checks(path)
        finally:
            git("checkout", "-q", info["branch"], cwd=path)

    def combined_failed(self, s, combined, checks):
        """Both sides passed alone but not together: the winning junior continues from the combined code."""
        key, info = s["id"], s["lanes"][s["winner"]]
        git("merge", "-q", "--ff-only", combined, cwd=info["path"])
        info["checks"] = None
        name = "combined-%s.md" % combined[:8]
        (self.runs(key) / name).write_text(
            "# Checks failed together with the newest %s\n\nNothing was merged into %s. Its newest commits are now "
            "in your branch. Fix the failures there.\n\n```\n%s\n```\n" % (self.main, self.main, show_checks(checks)))
        s.update(base_sha=combined, approved_sha=None, stage="building", open_lanes=[s["winner"]], feedback=[name])
        self.reset_limits(s)
        self.save(s, note="checks failed on the code combined with " + self.main)
        print("NOT MERGED: checks failed on the code combined with %s.\n%s" % (self.main, show_checks(checks)))
        return s

    def merge_pr(self, pr, sha, how, base=None):
        checks = run(["gh", "pr", "checks", pr, "--watch"], cwd=self.root, ok=True)
        if checks.returncode and "no checks reported" not in (checks.stdout + checks.stderr).lower():
            raise TeamError("CI is not green on %s:\n%s" % (pr, checks.stdout + checks.stderr))
        if base and git("rev-parse", self.base(self.main), cwd=self.root) != base:
            raise TeamError("%s changed while the checks ran. Run merge again." % self.main)
        run(["gh", "pr", "merge", pr, how, "--match-head-commit", sha], cwd=self.root)
        d = json.loads(run(["gh", "pr", "view", pr, "--json", "state,mergeCommit"], cwd=self.root).stdout)
        if d["state"] != "MERGED":
            raise TeamError("%s is not merged yet (state %s). A branch rule may need a person." % (pr, d["state"]))
        return d["mergeCommit"]["oid"]

    def checkout_ready(self, target):
        """True when the person's own checkout is on the target branch. It must then be clean."""
        if git("rev-parse", "--abbrev-ref", "HEAD", cwd=self.root) != target:
            return False
        if git("status", "--porcelain", "-uno", cwd=self.root):
            raise TeamError("Your checkout of %s has uncommitted changes. Commit or stash them first." % target)
        return True

    def merge_local(self, target, branch, msg, tested=False):
        """Merge in a throwaway worktree so the person's own checkout is not disturbed.

        With tested, 'branch' is a merge commit that passed the checks, and the target moves to exactly that commit."""
        if self.checkout_ready(target):
            path, temp = self.root, False
        else:
            path, temp = self.dir / "worktrees" / "_merge", True
            run(["git", "worktree", "remove", "--force", str(path)], cwd=self.root, ok=True)
            git("worktree", "add", "-q", str(path), target, cwd=self.root)
        try:
            how = ["--ff-only"] if tested else ["--no-ff", "-m", msg]
            p = run(["git", "merge"] + how + [branch], cwd=path, ok=True)
            if p.returncode and tested:
                raise TeamError("Could not move %s to the tested commit. If it changed while the checks ran, run merge "
                                "again.\n%s" % (target, p.stdout + p.stderr))
            if p.returncode:
                run(["git", "merge", "--abort"], cwd=path, ok=True)
                raise TeamError("Merge conflict with %s:\n%s" % (target, p.stdout + p.stderr))
            return self.head(path)
        finally:
            if temp:
                run(["git", "worktree", "remove", "--force", str(path)], cwd=self.root, ok=True)

    # ---------- release flow ----------
    def contains(self, ref, sha):
        return bool(sha) and run(["git", "merge-base", "--is-ancestor", sha, ref], cwd=self.root, ok=True).returncode == 0

    def release_start(self, version):
        version = valid_version(version)
        if self.state_file("releases", version).exists():
            raise TeamError("Release %s already exists." % version)
        base = self.base(self.main)
        prod = self.base(self.prod)
        ready, blocked = [], []
        for k in self.keys():
            t = self.load(k)
            if t["stage"] == "released" or not t["merge_shas"]:
                continue
            (ready if t["stage"] == "ready_for_release" else blocked).append(k)
        if blocked:
            raise TeamError("%s also contains tickets you have not signed off: %s. Finish or reject them first, "
                            "because a release ships everything on %s." % (self.main, ", ".join(blocked), self.main))
        if not ready:
            raise TeamError("No ticket is ready for release.")
        commits = git("log", "--first-parent", "--format=%h %s", "%s..%s" % (prod, base), cwd=self.root).splitlines()
        shas = [m for k in ready for m in self.load(k)["merge_shas"]]
        full = git("log", "--first-parent", "--format=%H", "%s..%s" % (prod, base), cwd=self.root).split()
        extra = [c for c, h in zip(commits, full) if h not in shas and "Bring release" not in c]
        branch, path = "release/" + version, self.dir / "worktrees" / ("release-" + version)
        self.add_worktree(path, branch, base)
        r = {"id": version, "stage": "preparing", "tickets": ready, "outside_team": extra, "branch": branch,
             "path": str(path), "sha": None, "pr": None, "history": []}
        self.runs(version).mkdir(parents=True, exist_ok=True)
        self.save(r, "releases", "release started")
        return r

    def release_submit(self, version, by):
        version = valid_version(version)
        r = self.load(version, "releases")
        self.expect(r, "preparing", "human_release")  # again after a review finding; approval pins the new commit
        if by != "devops":
            raise TeamError("Only devops prepares a release.")
        path = Path(r["path"])
        for name in ("CHANGELOG.md", "docs/releases/%s.md" % version):
            f = path / name
            if not f.exists() or version.lstrip("v") not in f.read_text():
                raise TeamError("%s is missing or does not mention %s." % (name, version))
        notes = (path / ("docs/releases/%s.md" % version)).read_text()
        missing = [t for t in r["tickets"] if t not in notes]
        if missing:
            raise TeamError("The release notes do not list: " + ", ".join(missing))
        checks = self.run_checks(path)
        if not checks["ok"]:
            raise TeamError("Checks failed on the release branch:\n" + show_checks(checks))
        r["sha"] = checks["sha"]
        if self.pr_mode():
            git("push", "-q", "-u", "origin", r["branch"], cwd=path)
            if not r["pr"]:
                r["pr"] = run(["gh", "pr", "create", "--base", self.prod, "--head", r["branch"], "--title",
                               "Release " + version, "--body-file", str(path / ("docs/releases/%s.md" % version))],
                              cwd=path).stdout.strip().splitlines()[-1]
        r["stage"] = "human_release"
        self.save(r, "releases", "devops submitted")
        return r

    def release_merge(self, version):
        version = valid_version(version)
        r = self.load(version, "releases")
        self.expect(r, "approved")
        if git("rev-parse", r["branch"], cwd=self.root) != r["sha"]:
            raise TeamError("The release branch changed after you approved it. Submit it again.")
        if not self.pr_mode() and git("status", "--porcelain", "-uno", cwd=self.root):
            raise TeamError("Your checkout has uncommitted changes. Commit or stash them first. Nothing was merged.")
        if self.pr_mode():
            merged = self.merge_pr(r["pr"], r["sha"], "--merge")
            run(["git", "fetch", "-q", "origin"], cwd=self.root)
            back = run(["gh", "pr", "create", "--base", self.main, "--head", r["branch"], "--title",
                        "Bring release %s files back to %s" % (version, self.main), "--body",
                        "Changelog and release files from %s." % version], cwd=self.root, ok=True).stdout.strip()
            r["back_merge_pr"] = back
        else:
            merged = self.merge_local(self.prod, r["branch"], "Release " + version)
            self.merge_local(self.main, r["branch"], "Bring release %s files back" % version)
        r["merge_sha"], r["stage"] = merged, "released"
        self.save(r, "releases", "merged into " + self.prod)
        git("tag", "-a", version, merged, "-m", "Release " + version, cwd=self.root)
        if self.pr_mode():
            git("push", "-q", "origin", "refs/tags/" + version, cwd=self.root)
        run(["git", "worktree", "remove", "--force", r["path"]], cwd=self.root, ok=True)
        for k in r["tickets"]:
            t = self.load(k)
            t["stage"] = "released"
            self.save(t, note="released in " + version)
        return r

    # ---------- what happens next ----------
    def next(self, s):
        k, d = s["id"], self.runs(s["id"])
        st = s["stage"]
        if st == "planning":
            step = next(p for p in PLAN_STEPS if len(s["plan_done"][p]) < 2)
            who = [LANES[l] for l in "ab" if l not in s["plan_done"][step]]
            return "Run %s, step '%s'." % (" and ".join(who), step)
        if st == "building":
            src = ["%s/%s" % (d, n) for n in s["feedback"]]
            return "Run %s, step 'build'.%s" % (" and ".join(LANES[l] for l in s["open_lanes"]),
                                               " Feedback to address: " + ", ".join(src) if src else "")
        return {
            "senior_review": "Run senior to review lane(s) %s. Review file: %s/review-senior-%d.md"
                             % (", ".join(s["lanes"]), d, s["senior_rounds"] + 1),
            "cto_review": "Run team.py open-pr %s, then run cto. Review file: %s/review-cto-%d.md" % (k, d, s["cto_rounds"] + 1),
            "senior_triage": "Run senior to turn the CTO review into %s/brief-%d.md, step 'brief'." % (d, s["cto_rounds"]),
            "ready_to_merge": "Run team.py merge %s." % k,
            "human_ui": "STOP. The person reviews the UI on %s, then types /approve-ui %s or /reject %s <reason>." % (self.main, k, k),
            "qa": "Run %s." % " and ".join(q for q in ("qa-a", "qa-b") if q not in s["qa"]),
            "human_qa": "STOP. Both QA agents passed. The person does their own test, then types /approve-qa %s or /reject %s <reason>." % (k, k),
            "ready_for_release": "STOP. The person types /release <version> when they want to ship.",
            "escalated": "STOP. The team could not agree within the round limit. The person reads %s and types /retry %s <guidance>." % (d, k),
            "released": "Done.",
        }[st]

    # ---------- people only, called by human_gate.py ----------
    def human(self, command, arg, text):
        with self.lock():
            return self._human(command, arg, text)

    def _human(self, command, arg, text):
        if command == "approve-release":
            r = self.load(valid_version(arg), "releases")
            self.expect(r, "human_release")
            if git("rev-parse", r["branch"], cwd=self.root) != r["sha"]:
                raise TeamError("The release branch changed after it was submitted.")
            r["stage"] = "approved"
            self.save(r, "releases", "human approved release")
            return "Release %s approved by the person. Now run: team.py release-merge %s" % (r["id"], r["id"])
        s = self.load(arg)
        if command == "approve-ui":
            self.expect(s, "human_ui")
            s["human"]["ui"], s["stage"] = s["merge_sha"], "qa"
        elif command == "approve-qa":
            self.expect(s, "human_qa")
            s["human"]["qa"], s["stage"] = s["merge_sha"], "ready_for_release"
        elif command == "reject":
            self.expect(s, "human_ui", "qa", "human_qa", "ready_for_release")
            if len(text.strip()) < 5:
                raise TeamError("Say what is wrong: /reject %s <reason>" % arg)
            self.rework(s, "Rejected by the person: " + text)
            return "%s sent back. %s" % (arg, self.next(s))
        elif command == "retry":
            self.expect(s, "escalated")
            name = "guidance-%d.md" % (s["senior_rounds"] + s["cto_rounds"])
            (self.runs(arg) / name).write_text("# Guidance from the person\n\n%s\n" % (text or "Continue."))
            s["feedback"].append(name)
            s["stage"] = s.pop("escalated_from")
            self.reset_limits(s)
        else:
            raise TeamError("Unknown command " + command)
        self.save(s, note="human " + command)
        return "%s: %s recorded. %s" % (arg, command, self.next(s))


def valid_id(key):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,60}", key or "") or ".." in key:
        raise TeamError("Ticket ids use letters, digits and dashes, for example SHOP-12.")
    return key


def valid_version(v):
    v = v if (v or "").startswith("v") else "v" + (v or "")
    if not re.fullmatch(r"v\d+\.\d+\.\d+", v):
        raise TeamError("Versions look like v1.2.0.")
    return v


def show_checks(c):
    return "\n".join("%s %s%s" % ("PASS" if r["ok"] else "FAIL", r["name"], "\n" + r["tail"] if r["tail"] else "")
                     for r in c["results"])


def main(argv=None):
    ap = argparse.ArgumentParser(prog="team.py")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("start"); p.add_argument("id"); p.add_argument("--file", help="ticket text; stdin if left out")
    p = sub.add_parser("submit"); p.add_argument("id"); p.add_argument("--by", required=True, choices=AGENTS); p.add_argument("--step", required=True)
    p = sub.add_parser("verdict"); p.add_argument("id"); p.add_argument("--by", required=True, choices=AGENTS); p.add_argument("--result", required=True); p.add_argument("--winner", choices=["a", "b"])
    for n in ("next", "open-pr", "merge", "check"):
        p = sub.add_parser(n); p.add_argument("id")
        if n == "check":
            p.add_argument("lane", choices=["a", "b"])
    p = sub.add_parser("status"); p.add_argument("id", nargs="?")
    p = sub.add_parser("release-start"); p.add_argument("version")
    p = sub.add_parser("release-submit"); p.add_argument("version"); p.add_argument("--by", required=True, choices=AGENTS)
    p = sub.add_parser("release-merge"); p.add_argument("version")
    a = ap.parse_args(argv)
    try:
        t = Team()
        if a.cmd == "start":
            s = t.start(a.id, Path(a.file).read_text() if a.file else sys.stdin.read())
        elif a.cmd == "submit":
            s = t.submit(a.id, a.by, a.step)
        elif a.cmd == "verdict":
            s = t.verdict(a.id, a.by, a.result, a.winner)
        elif a.cmd == "check":
            c = t.run_checks(t.load(a.id)["lanes"][a.lane]["path"])
            print(show_checks(c)); return 0 if c["ok"] else 1
        elif a.cmd == "status" and not a.id:
            for k in t.keys():
                s = t.load(k); print("%-14s %-18s %s" % (k, s["stage"], t.next(s)))
            for k in t.keys("releases"):
                print("%-14s %s" % (k, t.load(k, "releases")["stage"]))
            if not t.keys():
                print("No tickets yet. Type /ticket <id> <what you want built>.")
            return 0
        elif a.cmd.startswith("release-"):
            r = {"release-start": lambda: t.release_start(a.version),
                 "release-submit": lambda: t.release_submit(a.version, a.by),
                 "release-merge": lambda: t.release_merge(a.version)}[a.cmd]()
            print(json.dumps({k: v for k, v in r.items() if k != "history"}, indent=2)); return 0
        else:
            s = {"next": t.load, "status": t.load, "open-pr": t.open_pr, "merge": t.merge}[a.cmd](a.id)
        print("ticket: %s\nstage: %s\nrun folder: %s" % (s["id"], s["stage"], t.runs(s["id"])))
        for l, i in s["lanes"].items():
            print("%s worktree: %s (branch %s)" % (LANES[l], i["path"], i["branch"]))
        if s.get("winner"): print("winner: " + LANES[s["winner"]])
        if s.get("pr"): print("pull request: " + s["pr"])
        print("NEXT: " + t.next(s))
        return 0
    except TeamError as e:
        print("REFUSED: %s" % e, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
