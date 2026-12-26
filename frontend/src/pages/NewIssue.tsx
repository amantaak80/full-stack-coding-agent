import { useState, type FormEvent } from "react";
import { createIssue } from "../api/issues";
import { categorySchema, fieldErrors, issueForm } from "../api/schemas";
import { Field, FormError, LoginPrompt, PhotoField } from "../components/ui";
import { useAction, useSession, useStillHere, useTitle } from "../hooks";
import { CATEGORY_LABELS } from "../labels";
import { navigate } from "../router";

export function NewIssue() {
  useTitle("Report an issue");
  const { user } = useSession();
  const action = useAction();
  const [values, setValues] = useState({ title: "", description: "", category: "", location: "" });
  const [photo, setPhoto] = useState<File>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((old) => ({ ...old, [key]: event.target.value }));

  const stillHere = useStillHere();

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = issueForm.safeParse({ ...values, photo });
    setErrors(fieldErrors(parsed.error));
    if (!parsed.success) return;
    void action.run(async () => {
      const issue = await createIssue(parsed.data);
      if (stillHere.current) navigate(`#/issues/${issue.id}`);
    });
  }

  const shown = { ...action.error?.fields, ...errors };
  return (
    <div className="narrow">
      <h1>Report an issue</h1>
      {/* After a failed send the form stays, so typed text is not lost when a session ends. */}
      {!user && !action.error && !action.pending ? (
        <LoginPrompt action="post an issue" next="/new" />
      ) : (
        <form className="card form" onSubmit={submit} noValidate>
          <Field label="Title" error={shown.title} hint="One line that says what is wrong.">
            {(props) => <input {...props} maxLength={120} value={values.title} onChange={set("title")} />}
          </Field>
          <Field label="Category" error={shown.category}>
            {(props) => (
              <select {...props} value={values.category} onChange={set("category")}>
                <option value="">Choose one</option>
                {categorySchema.options.map((value) => (
                  <option key={value} value={value}>
                    {CATEGORY_LABELS[value]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Location" error={shown.location} hint="Street, landmark or area.">
            {(props) => <input {...props} maxLength={160} value={values.location} onChange={set("location")} />}
          </Field>
          <Field label="Description" error={shown.description}>
            {(props) => <textarea {...props} rows={5} maxLength={4000} value={values.description} onChange={set("description")} />}
          </Field>
          <PhotoField label="Photo (optional)" file={photo} error={shown.photo} onChange={setPhoto} />
          <FormError error={action.error} />
          {!user && !action.pending && <LoginPrompt action="post this" next="/new" />}
          <button type="submit" className="button" aria-disabled={action.pending}>
            {action.pending ? "Posting…" : "Post issue"}
          </button>
        </form>
      )}
    </div>
  );
}
