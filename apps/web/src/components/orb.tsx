"use client";

import { useEffect, useRef } from "react";

// The orb, which changes shape while `thinking`. Removing an animation snaps it back to a sphere,
// and browsers don't transition from an animated value. So when thinking ends, the current cycle
// plays out at triple speed and the animation stops at the cycle's end, which is a sphere.
export function Orb({ thinking = false, className = "" }: { thinking?: boolean; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const all = () => el.getAnimations({ subtree: true });
    if (thinking) {
      el.dataset.thinking = "";
      all().forEach((a) => a.updatePlaybackRate(1));
      return;
    }
    if (!("thinking" in el.dataset)) return;
    // No running animation (reduced motion): nothing to settle.
    if (!all().some((a) => a instanceof CSSAnimation && a.animationName === "orb-morph")) {
      delete el.dataset.thinking;
      return;
    }
    all().forEach((a) => a.updatePlaybackRate(3));
    const stop = (e: AnimationEvent) => {
      if (e.animationName === "orb-morph") delete el.dataset.thinking;
    };
    el.addEventListener("animationiteration", stop);
    return () => el.removeEventListener("animationiteration", stop);
  }, [thinking]);

  return <span ref={ref} className={`orb ${className}`} />;
}

// How long the settle can take: one 2.6 s cycle at triple speed, plus a frame.
export const SETTLE_MS = 900;
