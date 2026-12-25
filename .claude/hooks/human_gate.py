#!/usr/bin/env python3
"""Records a person's approval. Claude Code runs this only when somebody types
/approve-ui, /approve-qa, /approve-release, /reject or /retry in the prompt."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "team"))
import team  # noqa: E402

COMMANDS = {"approve-ui", "approve-qa", "approve-release", "reject", "retry"}


def main():
    e = json.load(sys.stdin)
    name = e.get("command_name", "").lstrip("/")
    if e.get("hook_event_name") != "UserPromptExpansion" or name not in COMMANDS:
        return 0
    arg, _, text = e.get("command_args", "").strip().partition(" ")
    try:
        if not arg:
            raise team.TeamError("Say which one, for example /%s %s" % (name, "v1.2.0" if name == "approve-release" else "SHOP-12"))
        print(team.Team(team.find_root(e.get("cwd"))).human(name, arg, text))
        return 0
    except Exception as err:  # never let the command continue unrecorded
        print("Not recorded: %s" % err, file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
