"use client";

import { useId, useRef } from "react";

// A button that asks before doing something that can't be undone. Focus starts on Cancel, the
// safe choice; Esc also cancels.
export function Confirm(props: {
  trigger: string;
  triggerLabel?: string;
  title: string;
  body: string;
  action: string;
  onConfirm: () => void;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  return (
    <>
      <button type="button" aria-label={props.triggerLabel} onClick={() => {
          dialog.current?.showModal();
          // React's autoFocus runs once on mount, while the dialog is closed, and never renders the
          // attribute showModal() looks for: focus the safe choice explicitly.
          cancel.current?.focus();
        }} className={props.className}>
        {props.trigger}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => {
          const d = dialog.current;
          if (d?.returnValue === "confirm") props.onConfirm();
          if (d) d.returnValue = "";
        }}
        className="m-auto max-w-md rounded border border-rule bg-sheet p-6 text-ink"
      >
        <h1 id={titleId} className="text-lg font-semibold break-words">
          {props.title}
        </h1>
        <p className="mt-2 text-sm text-ink-soft">{props.body}</p>
        <form method="dialog" className="mt-6 flex flex-wrap justify-end gap-3">
          <button value="confirm" className="rounded border border-alert px-4 py-2 text-sm font-semibold text-alert hover:bg-alert hover:text-white">
            {props.action}
          </button>
          <button ref={cancel} value="cancel" className="rounded bg-ink px-4 py-2 text-sm font-semibold text-white">
            Cancel
          </button>
        </form>
      </dialog>
    </>
  );
}
