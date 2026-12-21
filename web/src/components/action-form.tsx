"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

export type ActionState = { ok?: boolean; message?: string };

/**
 * A form bound to a server action that returns ActionState. Shows the
 * action's message under the form; inputs come in as children.
 *
 * - What was typed stays in the fields when the action refuses it, so the
 *   owner fixes one field instead of retyping the form; after a success the
 *   form is cleared as usual.
 * - `confirm` (opt-in, for destructive actions): the first press asks the
 *   question in place, and only «نعم» sends the form. Without JavaScript the
 *   form still works, without the question.
 * - `result` renders extra output from the action's state (a new link, a QR).
 * - `enterSubmits={false}`: Enter in a field does nothing. For a form with
 *   many fields and a button that acts on all of them, where an accidental
 *   Enter would be costly; the buttons still work with Enter and Space.
 */
export function ActionForm<S extends ActionState>({
  action,
  children,
  className,
  confirm,
  confirmLabel = "نعم، احذف",
  result,
  onSuccess,
  enterSubmits = true,
}: {
  action: (state: S, formData: FormData) => Promise<S>;
  children: ReactNode;
  className?: string;
  confirm?: string;
  confirmLabel?: string;
  result?: (state: S) => ReactNode;
  /** Runs once after each successful submit (not on render), e.g. to tell other parts of the page. */
  onSuccess?: (state: S) => void;
  enterSubmits?: boolean;
}) {
  const [awaited, formAction, pending] = useActionState<S, FormData>(
    action as (state: Awaited<S>, formData: FormData) => Promise<S>,
    {} as Awaited<S>,
  );
  const state = awaited as S;
  const formRef = useRef<HTMLFormElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState<FormData | null>(null);
  const returnFocus = useRef(false);

  const onSuccessRef = useRef(onSuccess);
  useEffect(() => {
    onSuccessRef.current = onSuccess;
  });

  // Clear the fields after a success only; a refused form keeps what was typed.
  useEffect(() => {
    if (!state.ok) return;
    formRef.current?.reset();
    onSuccessRef.current?.(state);
  }, [state]);

  useEffect(() => {
    if (asking) {
      cancelRef.current?.focus();
    } else if (returnFocus.current) {
      returnFocus.current = false;
      formRef.current?.querySelector<HTMLElement>("button, input:not([type=hidden]), select, textarea")?.focus();
    }
  }, [asking]);

  function send(data: FormData) {
    startTransition(() => formAction(data));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(event.currentTarget, submitter);
    if (confirm) setAsking(data);
    else send(data);
  }

  function cancel() {
    returnFocus.current = true;
    setAsking(null);
  }

  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={onSubmit}
      onKeyDown={(event) => {
        if (!enterSubmits && event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
      }}
      className={className}
      aria-busy={pending}
    >
      <fieldset disabled={pending} className={asking ? "hidden" : "contents"}>
        {children}
      </fieldset>
      {asking && (
        <div
          role="group"
          aria-label={confirm}
          className="flex flex-wrap items-center gap-2"
          onKeyDown={(e) => {
            if (e.key === "Escape") cancel();
          }}
        >
          <p className="text-sm font-medium text-zinc-900">{confirm}</p>
          <button
            type="button"
            className="btn-danger min-h-11"
            onClick={() => {
              const data = asking;
              setAsking(null);
              send(data);
            }}
          >
            {confirmLabel}
          </button>
          <button ref={cancelRef} type="button" className="btn-secondary min-h-11 px-3 py-2 text-sm" onClick={cancel}>
            تراجع
          </button>
        </div>
      )}
      {state.message && (
        <p role="alert" className={`w-full text-sm ${state.ok ? "text-emerald-700" : "text-red-700"}`}>
          {state.message}
        </p>
      )}
      {result?.(state)}
    </form>
  );
}
