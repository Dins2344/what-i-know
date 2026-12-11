"use client";

import { useState } from "react";
import { PauseIcon, PlayIcon } from "../icons";

// The landing page loops several animations; WCAG 2.2.2 asks for a way to stop them. Pausing sets
// a flag on <html> that the CSS (and the demo's timer) read.
export function MotionToggle() {
  const [paused, setPaused] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        const next = !paused;
        setPaused(next);
        if (next) document.documentElement.dataset.motion = "paused";
        else delete document.documentElement.dataset.motion;
      }}
      aria-label={paused ? "Play animations" : "Pause animations"}
      title={paused ? "Play animations" : "Pause animations"}
      className="grid size-9 place-items-center rounded-full text-ink-soft hover:bg-white/[0.07] hover:text-ink"
    >
      {paused ? <PlayIcon className="size-3.5" /> : <PauseIcon className="size-3.5" />}
    </button>
  );
}
