import { useState, type FormEvent } from "react";
import { createReply, listReplies } from "../api/issues";
import { replyForm } from "../api/schemas";
import { useAction, usePaged, useSession } from "../hooks";
import { formatDate } from "../labels";
import { Failure, Field, FormError, LoadMore, Loading, LoginPrompt, Person } from "./ui";

export function Replies({ issueId }: { issueId: number }) {
  const { user } = useSession();
  const replies = usePaged(`replies/${issueId}`, (page, signal) => listReplies(issueId, page, signal));
  const action = useAction();
  const [body, setBody] = useState("");
  const [problem, setProblem] = useState<string>();
  const [notice, setNotice] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const values = replyForm.safeParse({ body });
    setProblem(values.error?.issues[0]?.message);
    setNotice("");
    if (!values.success) return;
    void action.run(async () => {
      const reply = await createReply(issueId, values.data.body);
      setBody("");
      if (replies.more) setNotice("Reply posted. It is at the end: show more replies to see it.");
      else replies.append(reply);
    });
  }

  return (
    <section aria-labelledby="replies-heading" tabIndex={-1} data-region>
      <h2 id="replies-heading">Replies{!replies.loading && !replies.error && ` (${replies.count})`}</h2>
      {replies.loading && <Loading label="Loading replies…" />}
      {replies.error && <Failure message={replies.error.message} onRetry={replies.reload} />}
      {!replies.loading && !replies.error && replies.items.length === 0 && <p className="quiet">No replies yet.</p>}
      <ul className="replies">
        {replies.items.map((reply) => (
          <li key={reply.id} className="card">
            <p className="meta">
              <Person user={reply.author} />
              <span>{formatDate(reply.created_at)}</span>
            </p>
            <p className="text">{reply.body}</p>
          </li>
        ))}
      </ul>
      <LoadMore list={replies} label="Show more replies" />
      {/* After a failed send the form stays, so typed text is not lost when a session ends. */}
      {user || action.error || action.pending ? (
        <form className="form reply-form" onSubmit={submit} noValidate>
          <Field label="Add a reply" error={problem ?? action.error?.fields.body}>
            {(props) => <textarea {...props} rows={3} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />}
          </Field>
          <FormError error={action.error} />
          {notice && replies.more && <p role="status">{notice}</p>}
          <button type="submit" className="button" aria-disabled={action.pending}>
            {action.pending ? "Posting…" : "Post reply"}
          </button>
        </form>
      ) : (
        <LoginPrompt action="reply" next={`/issues/${issueId}`} />
      )}
    </section>
  );
}
