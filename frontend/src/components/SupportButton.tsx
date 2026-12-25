import { useState } from "react";
import { setSupport } from "../api/issues";
import type { Issue } from "../api/schemas";
import { useAction, useSession } from "../hooks";
import { FormError, LoginPrompt } from "./ui";

export function SupportButton({ issue }: { issue: Issue }) {
  const { user } = useSession();
  const action = useAction();
  const [state, setState] = useState(issue);
  const [asked, setAsked] = useState(false);
  const [source, setSource] = useState(issue);
  if (source !== issue) {
    setSource(issue);
    setState(issue);
  }
  const on = !!user && state.supported_by_me;

  function toggle() {
    if (!user) return setAsked(true);
    void action.run(async () => {
      const result = await setSupport(issue.id, !on);
      setState((old) => ({ ...old, ...result }));
    });
  }

  return (
    <div className="support">
      <button
        type="button"
        className={`support-button${on ? " on" : ""}`}
        aria-pressed={on}
        aria-label={`Support “${issue.title}”, ${state.support_count} so far`}
        aria-disabled={action.pending}
        onClick={toggle}
      >
        <span aria-hidden="true">▲</span>
        <span className="count">{state.support_count}</span>
        <span className="word">{on ? "Supported" : "Support"}</span>
      </button>
      {!user && asked && <LoginPrompt action="support this issue" next={`/issues/${issue.id}`} />}
      <FormError error={action.error} />
    </div>
  );
}
