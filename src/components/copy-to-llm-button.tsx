"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";

/**
 * Copies a pre-built prompt (the full audit converted into an implementation
 * task for a coding agent) to the clipboard.
 *
 * The prompt itself is assembled on the server from the audit data, so this
 * component only owns the interaction: the click, the clipboard write, and the
 * transient "Copied" confirmation. Keeping the text out of the client bundle
 * would be nicer, but a prompt is plain text and the clipboard API needs it
 * here anyway.
 */
export function CopyToLlmButton({
  prompt,
  className = "button button-ghost button-sm",
}: {
  prompt: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copy() {
    setFailed(false);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(prompt);
      } else {
        // Fallback for browsers without the async clipboard API.
        const textarea = document.createElement("textarea");
        textarea.value = prompt;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(textarea);
        if (!ok) throw new Error("copy failed");
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setFailed(true);
      window.setTimeout(() => setFailed(false), 3000);
    }
  }

  return (
    <button
      type="button"
      className={className}
      onClick={copy}
      title="Copy a complete implementation brief — every finding, URL, selector, observed and expected value — ready to paste into a coding agent"
    >
      {copied ? (
        <>
          <Icon name="check" size={16} /> Copied!
        </>
      ) : failed ? (
        <>
          <Icon name="close" size={16} /> Copy failed
        </>
      ) : (
        <>
          <Icon name="copy" size={16} /> Copy to LLM
        </>
      )}
    </button>
  );
}
