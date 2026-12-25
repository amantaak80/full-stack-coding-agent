import { useEffect, useId, useState, type ReactNode } from "react";
import type { ApiError } from "../api/client";
import { photoSchema, type Status, type User } from "../api/schemas";
import { ROLE_LABELS, STATUS_LABELS } from "../labels";

export const Person = ({ user }: { user: User }) => (
  <span className="person">
    <strong>{user.username}</strong>
    <span className={`role role-${user.role}`} title="Chosen by the person at sign-up. Not verified.">
      {ROLE_LABELS[user.role]} <small>· self-declared</small>
    </span>
  </span>
);

export const StatusPill = ({ status }: { status: Status }) => (
  <span className={`pill pill-${status}`}>{STATUS_LABELS[status]}</span>
);

export const Loading = ({ label }: { label: string }) => (
  <div className="state" role="status">
    <span className="spinner" aria-hidden="true" />
    {label}
  </div>
);

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="state empty">
    <strong>{title}</strong>
    {children}
  </div>
);

export const Failure = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <div className="state failure" role="alert">
    <span>{message}</span>
    {onRetry && (
      <button type="button" className="button secondary" onClick={onRetry}>
        Try again
      </button>
    )}
  </div>
);

type Paged = { more: boolean; loadingMore: boolean; moreError?: ApiError; loadMore: () => Promise<void> };

/** The next page of a list. A failure keeps what is loaded and retries only the page that failed. */
export function LoadMore({ list, label, className = "" }: { list: Paged; label: string; className?: string }) {
  if (!list.more) return null;
  if (list.moreError) return <Failure message={list.moreError.message} onRetry={() => void list.loadMore()} />;
  return (
    <button type="button" className={`button secondary ${className}`} disabled={list.loadingMore} onClick={() => void list.loadMore()}>
      {list.loadingMore ? "Loading…" : label}
    </button>
  );
}

export const FormError = ({ error }: { error: ApiError | null }) =>
  error && (
    <p className="form-error" role="alert">
      {error.message}
    </p>
  );

export function LoginPrompt({ action, next }: { action: string; next: string }) {
  const query = `?next=${encodeURIComponent(next)}`;
  return (
    <div className="prompt">
      <span>Log in to {action}.</span>
      <span className="row">
        <a className="button" href={`#/login${query}`}>
          Log in
        </a>
        <a className="button secondary" href={`#/signup${query}`}>
          Sign up
        </a>
      </span>
    </div>
  );
}

type FieldProps = {
  label: string;
  error?: string;
  hint?: string;
  children: (props: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => ReactNode;
};

export function Field({ label, error, hint, children }: FieldProps) {
  const id = useId();
  const described = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && (
        <span className="hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {children({ id, "aria-invalid": !!error, "aria-describedby": described })}
      {error && (
        <span className="field-error" id={`${id}-error`} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

type PhotoProps = { label: string; file: File | undefined; error?: string; onChange: (file: File | undefined) => void };

export function PhotoField({ label, file, error, onChange }: PhotoProps) {
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (!file || !photoSchema.safeParse(file).success) return setPreview("");
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const problem = file ? photoSchema.safeParse(file).error?.issues[0]?.message : undefined;

  return (
    <Field label={label} hint="JPEG, PNG or WebP, up to 5 MB." error={problem ?? error}>
      {(props) => (
        <>
          <input
            {...props}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => onChange(event.target.files?.[0])}
          />
          {preview && <img className="preview" src={preview} alt="The photo you chose" />}
        </>
      )}
    </Field>
  );
}
