"use client";

import { useId, useState } from "react";

/**
 * A password field with a show/hide toggle.
 *
 * ## Why this component owns its own label
 *
 * It originally did not. It was rendered *inside* the page's usual
 * `<label className="field"><span>Password</span><PasswordInput/></label>`.
 *
 * That breaks the field. A `<label>` may contain at most one labelable element,
 * and this adds a `<button>`, so the input's accessible name became the
 * concatenation of everything inside the label:
 *
 *     "Password 👁 Show password"
 *
 * The button's own text leaked into the input's name, and the input's name grew
 * every time the toggle changed. It only showed up in the accessibility tree —
 * the DOM looked fine and the page passed a visual review. Fixed by rendering
 * the label here with an explicit `htmlFor`/`id` pair, so the `<button>` is a
 * **sibling** of the input rather than a descendant of its label.
 *
 * ## The other parts that are easy to get wrong
 *
 * **`aria-pressed` rather than a changing label.** The button's accessible name
 * stays "Show password" either way; the *state* changes. Swapping the visible
 * label to "Hide password" instead would mean a screen-reader user hears a
 * button whose name changed after they pressed it, with no way to tell whether
 * it is now on or off. `aria-pressed` is the pattern for a toggle button.
 *
 * **`type` toggles, the value does not.** Only `type` flips between `password`
 * and `text`; the value and the caret stay put. Clearing and retyping on each
 * toggle would drop the caret to the end and destroy any in-progress IME
 * composition — painful with a password manager or a non-Latin keyboard.
 *
 * **`autoComplete` is untouched.** Switching to `text` and back must not disturb
 * `current-password` / `new-password` or browsers stop offering to fill it.
 *
 * **`minLength` is deliberately not passed to the DOM when hiding is off** — see
 * the comment at the call site in `auth-form.tsx`.
 */
export function PasswordInput({
  value,
  onChange,
  label,
  hint,
  autoComplete,
  required,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Visible label text, associated with the input via `htmlFor`. */
  label: string;
  /** Optional help text rendered under the input. */
  hint?: string;
  autoComplete?: "current-password" | "new-password";
  required?: boolean;
  disabled?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>

      <div className="password-field">
        <input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          required={required}
          disabled={disabled}
          aria-describedby={hint ? hintId : undefined}
        />
        <button
          type="button"
          className="password-toggle"
          // `button`, never `submit` — pressing this must not submit the form.
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-label={visible ? "Hide password" : "Show password"}
          // Not `aria-controls` pointing at the input: the button does not
          // control the input's existence, it controls how it is masked, which
          // `aria-pressed` already conveys.
          disabled={disabled}
        >
          <span aria-hidden="true" className="password-toggle-icon">
            {visible ? "🙈" : "👁"}
          </span>
        </button>
      </div>

      {hint ? (
        <span className="field-hint" id={hintId}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}