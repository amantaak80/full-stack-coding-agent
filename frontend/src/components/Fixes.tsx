import { useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import { approveFix, declineFix, listFixes, reportFix } from "../api/issues";
import { declineForm, fieldErrors, fixForm, type Fix, type Issue } from "../api/schemas";
import { useAction, usePaged, useSession } from "../hooks";
import { formatDate } from "../labels";
import { Failure, Field, FormError, LoadMore, Loading, LoginPrompt, Person, PhotoField } from "./ui";

const DECISION_LABELS: Record<Fix["decision"], string> = {
  pending: "Waiting for the owner",
  approved: "Approved by the owner",
  declined: "Declined by the owner",
};

export function Fixes({ issue, onChanged }: { issue: Issue; onChanged: () => void }) {
  const fixes = usePaged(`fixes/${issue.id}`, (page, signal) => listFixes(issue.id, page, signal));
  const changed = () => {
    onChanged();
    fixes.reload();
  };

  return (
    <section aria-labelledby="fixes-heading">
      <h2 id="fixes-heading">Fix reports</h2>
      {fixes.loading && <Loading label="Loading fix reports…" />}
      {fixes.error && <Failure message={fixes.error.message} onRetry={fixes.reload} />}
      {!fixes.loading && !fixes.error && fixes.items.length === 0 && <p className="quiet">Nobody has reported this fixed yet.</p>}
      {fixes.items.map((fix) => (
        <FixCard key={fix.id} fix={fix} issue={issue} onChanged={changed} />
      ))}
      <LoadMore list={fixes} label="Show older reports" />
      {issue.status === "open" && <ReportForm issue={issue} onChanged={changed} />}
    </section>
  );
}

function FixCard({ fix, issue, onChanged }: { fix: Fix; issue: Issue; onChanged: () => void }) {
  const { user } = useSession();
  const action = useAction();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string>();
  const canDecide = fix.decision === "pending" && user?.id === issue.owner.id;

  function decide(send: () => Promise<Fix>) {
    void action.run(async () => {
      try {
        await send();
      } catch (error) {
        onChanged(); // someone else may have changed it; show what is true now
        throw error;
      }
      onChanged();
    });
  }

  function decline(event: FormEvent) {
    event.preventDefault();
    const values = declineForm.safeParse({ reason });
    setProblem(values.error?.issues[0]?.message);
    if (values.success) decide(() => declineFix(fix.id, values.data.reason));
  }

  return (
    <article className={`card fix fix-${fix.decision}`}>
      {fix.photo_url && <img src={fix.photo_url} alt={`Photo of the result sent by ${fix.reporter.username}`} />}
      <div className="fix-body">
        <p className={`decision decision-${fix.decision}`}>
          {DECISION_LABELS[fix.decision]}
          {fix.decided_at && ` on ${formatDate(fix.decided_at)}`}
        </p>
        <p className="meta">
          Reported fixed by <Person user={fix.reporter} />
          <span>{formatDate(fix.created_at)}</span>
        </p>
        {fix.note && <p>{fix.note}</p>}
        {fix.reason && (
          <p className="reason">
            <strong>Why it was declined:</strong> {fix.reason}
          </p>
        )}
        {/* A half-written reason stays on screen if the session ends while sending it. */}
        {(canDecide || (declining && action.error?.status === 401)) && (
          <div className="decide">
            <p>
              <strong>Is it really fixed?</strong> Only you can decide, as you posted this issue.
            </p>
            {declining ? (
              <form onSubmit={decline} noValidate>
                <Field label="What is still wrong?" error={problem ?? action.error?.fields.reason}>
                  {(props) => (
                    <textarea {...props} rows={3} maxLength={500} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
                  )}
                </Field>
                <div className="row">
                  <button type="submit" className="button danger" disabled={action.pending}>
                    Decline and reopen
                  </button>
                  <button type="button" className="button secondary" onClick={() => setDeclining(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="row">
                <button type="button" className="button" disabled={action.pending} onClick={() => decide(() => approveFix(fix.id))}>
                  Yes, approve the fix
                </button>
                <button type="button" className="button secondary" onClick={() => setDeclining(true)}>
                  No, decline
                </button>
              </div>
            )}
          </div>
        )}
        <FormError error={action.error} />
      </div>
    </article>
  );
}

function ReportForm({ issue, onChanged }: { issue: Issue; onChanged: () => void }) {
  const { user } = useSession();
  const action = useAction();
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState<File>();
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  // After a failed send the form stays, so typed text is not lost when a session ends.
  if (!user && !action.error) return <LoginPrompt action="report this as fixed" next={`/issues/${issue.id}`} />;
  if (!open) {
    return (
      <button type="button" className="button secondary" onClick={() => setOpen(true)}>
        This is fixed: add a photo
      </button>
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const values = fixForm.safeParse({ photo, note });
    setErrors(fieldErrors(values.error));
    if (!values.success) return;
    void action.run(async () => {
      try {
        await reportFix(issue.id, values.data.photo, values.data.note);
      } catch (error) {
        // Someone else reported it first: reload, which shows their report instead of this form.
        if (error instanceof ApiError && error.status === 409) onChanged();
        throw error;
      }
      onChanged();
    });
  }

  const shown = { ...action.error?.fields, ...errors };
  return (
    <form className="card form" onSubmit={submit} noValidate>
      <h3>Report it fixed</h3>
      <PhotoField label="Photo of the result" file={photo} error={shown.photo} onChange={setPhoto} />
      <Field label="Note (optional)" error={shown.note}>
        {(props) => <textarea {...props} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      <FormError error={action.error} />
      <div className="row">
        <button type="submit" className="button" disabled={action.pending}>
          {action.pending ? "Sending…" : "Send to the owner"}
        </button>
        <button type="button" className="button secondary" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
