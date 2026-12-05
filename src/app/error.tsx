"use client"; // Error boundaries must be Client Components

import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui";

/** Styled fallback for unexpected server/render errors (e.g. the database is unreachable). */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="space-y-6 py-16 text-center">
      <p className="font-display text-5xl">History hiccuped.</p>
      <p className="text-muted">Something went wrong on our side. Your saved stories are safe.</p>
      <div className="flex justify-center gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <Link href="/" className="inline-flex items-center rounded-xl px-4 py-3 text-sm font-semibold text-muted hover:text-paper">
          Back to start
        </Link>
      </div>
    </div>
  );
}
