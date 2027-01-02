/*
 * From Uiverse.io by Galahhad - https://uiverse.io/Galahhad/happy-warthog-87
 * MIT License, Copyright (c) Galahhad (Galahad)
 */
"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";

export const THEME_OPTIONS = ["light", "dark", "system"] as const;
const subscribe = () => () => {};

export function ThemeSelect() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const isDark = mounted && resolvedTheme === "dark";
  const nextTheme = isDark ? "light" : "dark";

  return (
    <label
      className={`theme-picker sf-theme-switch${isDark ? " is-dark" : ""}`}
      title={`Switch to ${nextTheme} mode`}
    >
      <input
        type="checkbox"
        role="switch"
        className="sf-theme-switch-input"
        aria-label="Color theme"
        aria-checked={isDark}
        checked={isDark}
        disabled={!mounted}
        onChange={(event) => setTheme(event.target.checked ? "dark" : "light")}
      />
      <span className="sf-theme-switch-slider" aria-hidden="true" />
    </label>
  );
}
