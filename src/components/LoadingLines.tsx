"use client";

import { useEffect, useState } from "react";
import { Spinner } from "./ui";

/** Rotating flavor text while the model works (calls take 3-10s). */
export function LoadingLines({ lines }: { lines: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % lines.length), 2200);
    return () => clearInterval(t);
  }, [lines.length]);

  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 py-2 text-sm text-muted">
      <Spinner />
      <span key={i} className="animate-rise">
        {lines[i]}
      </span>
    </div>
  );
}
