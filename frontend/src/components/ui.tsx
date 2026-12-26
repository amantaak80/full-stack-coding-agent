import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type Ref } from "react";
import type { ApiError } from "../api/client";
import { photoSchema, type Status, type User } from "../api/schemas";
import { useTakeFocus } from "../hooks";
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

type FailureProps = {
  message: string;
  onRetry?: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  /** For a retry after which the caller places focus itself. */
  callerTakesFocus?: boolean;
};

export function Failure({ message, onRetry, buttonRef, callerTakesFocus }: FailureProps) {
  function retry(event: MouseEvent<HTMLButtonElement>) {
    // The button goes away once this works, so focus moves to the part of the page it belongs to.
    if (!callerTakesFocus) event.currentTarget.closest<HTMLElement>("[data-region]")?.focus({ preventScroll: true });
    onRetry?.();
  }
  return (
    <div className="state failure" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="button secondary" ref={buttonRef} onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

type Paged = { more: boolean; loadingMore: boolean; moreError?: ApiError; loadMore: () => Promise<void> };

/** The next page of a list. A failure keeps what is loaded and retries only the page that failed. */
export function LoadMore({ list, label, className = "" }: { list: Paged; label: string; className?: string }) {
  // The button, "Try again" and the end line replace each other. Never scroll to them: they sit below the
  // new items, which would be left above the window.
  const [takeFocus, arm] = useTakeFocus({ preventScroll: true, stayArmed: true });
  const [used, setUsed] = useState(false);

  function load() {
    arm();
    setUsed(true);
    if (!list.loadingMore) void list.loadMore();
  }

  if (!list.more) {
    // Says where focus went when the button that had it is gone.
    return used ? (
      <p className={`quiet end ${className}`} tabIndex={-1} ref={takeFocus}>
        That is everything.
      </p>
    ) : null;
  }
  if (list.moreError) return <Failure message={list.moreError.message} buttonRef={takeFocus} onRetry={load} callerTakesFocus />;
  return (
    <button type="button" className={`button secondary ${className}`} ref={takeFocus} aria-disabled={list.loadingMore} onClick={load}>
      {list.loadingMore ? "Loading…" : label}
    </button>
  );
}

/**
 * The button that sends a form. Errors, notices and new replies appear above it and push it down, so while
 * it has the focus it is kept in the window.
 */
export function SubmitButton({ pending, className = "button", children }: { pending: boolean; className?: string; children: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  // No dependencies: anything that renders the form again can have moved the button.
  useLayoutEffect(() => {
    if (document.activeElement === button.current) button.current?.scrollIntoView?.({ block: "nearest" });
  });
  return (
    <button type="submit" className={className} ref={button} aria-disabled={pending}>
      {children}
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

type PhotoProps = {
  label: string;
  file: File | undefined;
  error?: string;
  onChange: (file: File | undefined) => void;
  inputRef?: Ref<HTMLInputElement>;
};

export function PhotoField({ label, file, error, onChange, inputRef }: PhotoProps) {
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
            ref={inputRef}
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => onChange(event.target.files?.[0])}
          />
          {preview && <img className="preview" src={preview} alt="The photo you chose" onError={() => setPreview("")} />}
        </>
      )}
    </Field>
  );
}
