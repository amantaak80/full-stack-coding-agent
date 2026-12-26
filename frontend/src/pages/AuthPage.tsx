import { useState, type FormEvent } from "react";
import { logIn, signUp } from "../api/auth";
import { fieldErrors, loginForm, roleSchema, signupForm } from "../api/schemas";
import { Field, FormError } from "../components/ui";
import { useAction, useSession, useStillHere, useTitle } from "../hooks";
import { ROLE_LABELS } from "../labels";
import { navigate } from "../router";

export function AuthPage({ mode, next }: { mode: "login" | "signup"; next: string }) {
  const signup = mode === "signup";
  const title = signup ? "Sign up" : "Log in";
  useTitle(title);
  const { setUser, refresh } = useSession();
  const action = useAction();
  const [values, setValues] = useState({ username: "", password: "", role: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const stillHere = useStillHere();

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = (signup ? signupForm : loginForm).safeParse(values);
    setErrors(fieldErrors(parsed.error));
    if (!parsed.success) return;
    void action.run(async () => {
      await refresh(); // makes sure the CSRF cookie is there and current
      const me = signup ? await signUp(signupForm.parse(values)) : await logIn(loginForm.parse(values));
      setUser(me.user);
      if (stillHere.current) navigate(`#${next}`);
    });
  }

  const shown = { ...action.error?.fields, ...errors };
  const query = next === "/" ? "" : `?next=${encodeURIComponent(next)}`;
  return (
    <div className="narrow">
      <h1>{title}</h1>
      <form className="card form" onSubmit={submit} noValidate>
        <Field label="Username" error={shown.username}>
          {(props) => (
            <input {...props} autoComplete="username" autoCapitalize="none" value={values.username} onChange={(e) => setValues({ ...values, username: e.target.value })} />
          )}
        </Field>
        <Field label="Password" error={shown.password} hint={signup ? "At least 8 characters, not a common one." : undefined}>
          {(props) => (
            <input {...props} type="password" autoComplete={signup ? "new-password" : "current-password"} value={values.password} onChange={(e) => setValues({ ...values, password: e.target.value })} />
          )}
        </Field>
        {signup && (
          <fieldset aria-describedby="role-hint">
            <legend>Who are you?</legend>
            <span className="hint" id="role-hint">
              Shown next to your name as self-declared. Nobody checks it.
            </span>
            {roleSchema.options.map((role) => (
              <label key={role} className="choice">
                <input type="radio" name="role" value={role} checked={values.role === role} onChange={() => setValues({ ...values, role })} />
                {ROLE_LABELS[role]}
              </label>
            ))}
            {shown.role && (
              <span className="field-error" role="alert">
                {shown.role}
              </span>
            )}
          </fieldset>
        )}
        <FormError error={action.error} />
        <button type="submit" className="button" aria-disabled={action.pending}>
          {action.pending ? "Please wait…" : title}
        </button>
        <p className="quiet">
          {signup ? "Already have an account? " : "New here? "}
          <a href={`#/${signup ? "login" : "signup"}${query}`}>{signup ? "Log in" : "Sign up"}</a>
        </p>
      </form>
    </div>
  );
}
