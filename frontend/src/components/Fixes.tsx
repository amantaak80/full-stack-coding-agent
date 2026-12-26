import { useRef, useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import { approveFix, declineFix, listFixes, reportFix } from "../api/issues";
import { declineForm, fieldErrors, fixForm, type Fix, type Issue } from "../api/schemas";
import { useAction, usePaged, useSession, useTakeFocus } from "../hooks";
import { formatDate } from "../labels";
import { Failure, Field, FormError, LoadMore, Loading, LoginPrompt, Person, PhotoField } from "./ui";

const DECISION_LABELS: Record<Fix["decision"], string> = {
  pending: "Waiting for the owner",
  approved: "Approved by the owner",
  declined: "Declined by the owner",
};

// Scrolls at once: Safari puts off the scroll that comes with focus(), and loses it while the page around
// the message is still changing.
function showOnMount(element: HTMLElement | null) {
  element?.focus({ preventScroll: true });
  element?.scrollIntoView?.({ block: "center" });
}

export function Fixes({ issue, onChanged }: { issue: Issue; onChanged: () => void }) {
  const fixes = usePaged(`fixes/${issue.id}`, (page, signal) => listFixes(issue.id, page, signal));
  const [refused, setRefused] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const changed = () => {
    onChanged();
    fixes.reload();
  };
  // The control that was used is about to go away.
  const done = () => {
    setRefused(false);
    changed();
    heading.current?.focus();
  };
  const refuse = () => {
    setRefused(true);
    changed();
  };

  return (
    <section aria-labelledby="fixes-heading" tabIndex={-1} data-region>
      <h2 id="fixes-heading" ref={heading} tabIndex={-1}>
        Fix reports
      </h2>
      {refused && issue.status !== "open" && (
        <p className="form-error" role="alert" tabIndex={-1} ref={showOnMount}>
          This was already reported fixed, so your photo and note were not sent.
        </p>
      )}
      {fixes.loading && <Loading label="Loading fix reports…" />}
      {fixes.error && <Failure message={fixes.error.message} onRetry={fixes.reload} />}
      {!fixes.loading && !fixes.error && fixes.items.length === 0 && <p className="quiet">Nobody has reported this fixed yet.</p>}
      {fixes.items.map((fix) => (
        <FixCard key={fix.id} fix={fix} issue={issue} onChanged={changed} onDone={done} />
      ))}
      <LoadMore list={fixes} label="Show older reports" />
      {issue.status === "open" && <ReportForm issue={issue} onDone={done} onRefused={refuse} />}
    </section>
  );
}

type FixCardProps = { fix: Fix; issue: Issue; onChanged: () => void; onDone: () => void };

function FixCard({ fix, issue, onChanged, onDone }: FixCardProps) {
  const { user } = useSession();
  const action = useAction();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string>();
  const [declineButton, returnToDecline] = useTakeFocus();
  const canDecide = fix.decision === "pending" && user?.id === issue.owner.id;

  function decide(send: () => Promise<Fix>) {
    void action.run(async () => {
      try {
        await send();
      } catch (error) {
        // Someone else may have changed it; show what is true now. After a 409 the buttons are gone.
        if (error instanceof ApiError && error.status === 409) onDone();
        else onChanged();
        throw error;
      }
      onDone();
    });
  }

  function cancel() {
    setDeclining(false);
    setReason("");
    setProblem(undefined);
    action.reset();
    returnToDecline();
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
        {(canDecide || (declining && (action.pending || action.error?.status === 401))) && (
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
                  <button type="submit" className="button danger" aria-disabled={action.pending}>
                    Decline and reopen
                  </button>
                  <button type="button" className="button secondary" onClick={cancel}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="row">
                <button type="button" className="button" aria-disabled={action.pending} onClick={() => decide(() => approveFix(fix.id))}>
                  Yes, approve the fix
                </button>
                <button type="button" className="button secondary" ref={declineButton} onClick={() => setDeclining(true)}>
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

function ReportForm({ issue, onDone, onRefused }: { issue: Issue; onDone: () => void; onRefused: () => void }) {
  const { user } = useSession();
  const action = useAction();
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState<File>();
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [photoInput, enterForm] = useTakeFocus();
  const [opener, returnToOpener] = useTakeFocus();

  // After a failed send the form stays, so typed text is not lost when a session ends.
  if (!user && !action.error && !action.pending) return <LoginPrompt action="report this as fixed" next={`/issues/${issue.id}`} />;
  if (!open) {
    return (
      <button
        type="button"
        className="button secondary"
        ref={opener}
        onClick={() => {
          enterForm();
          setOpen(true);
        }}
      >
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
        if (error instanceof ApiError && error.status === 409) onRefused();
        throw error;
      }
      onDone();
    });
  }

  function cancel() {
    setOpen(false);
    setPhoto(undefined);
    setNote("");
    setErrors({});
    action.reset();
    returnToOpener();
  }

  const shown = { ...action.error?.fields, ...errors };
  return (
    <form className="card form" onSubmit={submit} noValidate>
      <h3>Report it fixed</h3>
      <PhotoField label="Photo of the result" file={photo} error={shown.photo} onChange={setPhoto} inputRef={photoInput} />
      <Field label="Note (optional)" error={shown.note}>
        {(props) => <textarea {...props} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      <FormError error={action.error} />
      <div className="row">
        <button type="submit" className="button" aria-disabled={action.pending}>
          {action.pending ? "Sending…" : "Send to the owner"}
        </button>
        <button type="button" className="button secondary" onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
