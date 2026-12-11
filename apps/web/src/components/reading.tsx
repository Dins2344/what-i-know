import type { Progress, VersionStatus } from "@/lib/api";

export const isReading = (status: VersionStatus) => status !== "ready" && status !== "failed";

export function Dots() {
  return (
    <span aria-hidden="true" className="dots">
      <i />
      <i />
      <i />
    </span>
  );
}

// Fills by pages once they're counted; until then (uploading, queued, indexing) a light travels along it.
export function ReadingBar({ progress }: { progress?: Progress }) {
  const total = progress?.pagesTotal;
  const pct = total ? Math.round(((progress.pagesDone ?? 0) / total) * 100) : null;
  return (
    <span aria-hidden="true" className="reading-bar">
      {pct === null ? <span data-indeterminate="" /> : <span style={{ width: `${Math.max(pct, 4)}%` }} />}
    </span>
  );
}
