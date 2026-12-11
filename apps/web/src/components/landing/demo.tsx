"use client";

import { useEffect, useRef, useState } from "react";
import { SparkleIcon, SendIcon } from "../icons";
import { Orb } from "../orb";

// A replay of the app answering one question about a sample lease: question, search, two
// verified sentences with their quotes, then the quote highlighted on its page. Runs only while on
// screen, holds still when animations are paused, and shows the finished state under reduced motion.
const LAST = 7;
const HOLD = 5; // extra ticks on the finished state before replaying

export function Demo() {
  const box = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(LAST);

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let visible = false;
    let tick = 0;
    const io = new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting), { threshold: 0.35 });
    if (box.current) io.observe(box.current);
    const timer = setInterval(() => {
      if (!visible || document.documentElement.dataset.motion === "paused") return;
      tick = (tick + 1) % (LAST + HOLD + 1);
      setStep(Math.min(tick, LAST));
    }, 900);
    return () => {
      clearInterval(timer);
      io.disconnect();
    };
  }, []);

  const on = (n: number) => (step >= n ? "opacity-100 translate-y-0 blur-0" : "pointer-events-none translate-y-2 opacity-0 blur-[3px]");
  const fade = "transition-[opacity,translate,filter] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]";
  const thinking = step >= 2 && step < 4;

  return (
    <div ref={box} className="grid gap-4 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]" aria-hidden="true">
      {/* Conversation */}
      <div className="flex min-h-[26rem] flex-col rounded-2xl border border-rule bg-black/25 p-5">
        <div className="flex-1 space-y-5">
          <div className={`flex justify-end ${fade} ${on(1)}`}>
            <p className="glass max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-sm font-semibold">How much notice do I need to give to end the lease?</p>
          </div>
          <div className={`flex gap-3 ${fade} ${on(2)}`}>
            <Orb thinking={thinking} className="mt-0.5 size-6" />
            <div className="min-w-0 flex-1 space-y-4 text-[0.95rem] leading-relaxed">
              {step < 4 && <p className="text-sm text-ink-soft">{step < 3 ? "Searching your documents…" : "Writing the answer…"}</p>}
              <div className={`${fade} ${on(4)}`}>
                <p>Either party can end the lease after the first term with 90 days&apos; written notice.</p>
                <p className={`mt-1.5 text-xs ${fade} ${on(5)}`}>
                  <span className="quote px-0.5 font-serif">“either party may end this Lease by giving 90 days&apos; written notice”</span>{" "}
                  <span className="text-ink-soft">Lease, page 3</span>
                </p>
              </div>
              <div className={`${fade} ${on(5)}`}>
                <p>Notice has to be in writing.</p>
                <p className={`mt-1.5 text-xs ${fade} ${on(6)}`}>
                  <span className="quote px-0.5 font-serif">“Notices under this Lease must be given in writing”</span>{" "}
                  <span className="text-ink-soft">Lease, page 5</span>
                </p>
              </div>
            </div>
          </div>
        </div>
        <div className="glass mt-5 flex items-center gap-3 rounded-2xl px-4 py-3 text-sm text-ink-soft">
          <SparkleIcon className="size-4 text-glow" />
          <span className="flex-1">Ask a question about your documents</span>
          <span className="grid size-7 place-items-center rounded-full bg-ink text-paper">
            <SendIcon className="size-3.5" />
          </span>
        </div>
      </div>

      {/* The cited page */}
      <div className="relative rounded-2xl border border-rule bg-black/25 p-5">
        <p className="text-sm font-bold">Sample lease</p>
        <p className="text-xs text-ink-soft">Version 2, page 3</p>
        <div className="mt-4 rounded-lg bg-[#f6f5f1] p-5 font-serif text-[0.8rem] leading-relaxed text-[#2a2a26] shadow-[0_20px_40px_-20px_rgb(0_0_0/0.8)]">
          <p className="font-sans text-[0.7rem] font-bold tracking-[0.14em] text-[#55554f] uppercase">7. Term and renewal</p>
          <p className="mt-2">
            The Lease begins on 1 March 2026 and runs for an initial term of twenty-four months. After the first term,{" "}
            <mark className={`rounded-[2px] px-0.5 transition-[background-color] duration-700 ${step >= 7 ? "" : "!bg-transparent"}`}>
              either party may end this Lease by giving 90 days&apos; written notice
            </mark>{" "}
            to the other.
          </p>
          <p className="mt-2 text-[#6a6a63]">
            Rent continues to be payable until the end of the notice period. Any deposit is returned within thirty days of the keys being handed back.
          </p>
          <div className="mt-3 space-y-1.5">
            <span className="block h-1.5 w-full rounded bg-black/[0.07]" />
            <span className="block h-1.5 w-11/12 rounded bg-black/[0.07]" />
            <span className="block h-1.5 w-4/5 rounded bg-black/[0.07]" />
          </div>
        </div>
        <span className="absolute top-4 right-4 rounded-full border border-rule px-2.5 py-1 text-[0.65rem] font-bold tracking-[0.12em] text-ink-soft uppercase">
          Example
        </span>
      </div>
    </div>
  );
}
