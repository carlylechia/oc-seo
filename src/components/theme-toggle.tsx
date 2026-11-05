"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/icon";

/**
 * Light/dark theme control.
 *
 * ## Why the icon is not React state
 *
 * The theme attribute is set by a tiny inline script in the root layout before
 * the first paint, so the page never flashes the wrong colours. React cannot
 * know that attribute during server rendering, so deriving the icon from state
 * would either flash the wrong glyph on hydration or force the button to render
 * nothing until an effect ran. Instead both icons are always in the DOM and CSS
 * shows the one that matches `[data-theme]` — correct on the first frame, with
 * no hydration mismatch.
 *
 * State is still needed for the accessible name and `aria-pressed`, because
 * those are attributes rather than paint. They are allowed to settle one tick
 * after mount; a screen reader reaching the button a fraction later hears the
 * truth, and the visual affordance never lies.
 *
 * ## Persistence
 *
 * The stored value is a preference, not a snapshot. With nothing stored the
 * page follows the OS and keeps following it if the OS changes while open. The
 * moment someone presses the button, their choice is written and the media
 * query stops overriding it.
 */

type Theme = "light" | "dark";

const STORAGE_KEY = "theme";
const DARK_CHROME = "#0b1120";
const LIGHT_CHROME = "#f7f9fc";

function systemTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    // Private browsing can throw on access. Falling back to the OS preference
    // is better than crashing a button that is only meant to change colours.
    return null;
  }
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;

  // The browser paints its own chrome from every `theme-color` tag it can
  // match. Setting them all keeps the address bar in step after a manual
  // choice, which the media-query versions in `viewport` cannot know about.
  const chrome = theme === "dark" ? DARK_CHROME : LIGHT_CHROME;
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute("content", chrome));
}

export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    const current = (document.documentElement.dataset.theme as Theme | undefined) ?? systemTheme();
    setTheme(current);

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      // A stored choice wins over the OS, now and later.
      if (storedTheme()) return;
      const next: Theme = media.matches ? "dark" : "light";
      applyTheme(next);
      setTheme(next);
    };

    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  function toggle() {
    const current =
      theme ?? ((document.documentElement.dataset.theme as Theme | undefined) ?? systemTheme());
    const next: Theme = current === "dark" ? "light" : "dark";

    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // The theme still changes for this page view; only the memory is lost.
    }

    applyTheme(next);
    setTheme(next);
  }

  const isDark = theme === "dark";
  const label = isDark ? "Switch to light theme" : "Switch to dark theme";

  return (
    <button
      type="button"
      className={className ? `theme-toggle ${className}` : "theme-toggle"}
      onClick={toggle}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
    >
      <Icon name="moon" size={18} className="theme-icon-moon" />
      <Icon name="sun" size={18} className="theme-icon-sun" />
    </button>
  );
}
