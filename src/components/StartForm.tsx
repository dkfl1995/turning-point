"use client";

import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { LEADER_NAME_MAX } from "@/domain/inputs";
import { api, ApiError } from "@/lib/api-client";
import { LoadingLines } from "./LoadingLines";
import { Button, ErrorNote } from "./ui";

const EXAMPLES = ["Tim Cook", "Satya Nadella", "Indra Nooyi", "Jeff Bezos", "Reed Hastings", "Howard Schultz"];

export function StartForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigatedAway = useRef(false);

  // Cache Components keeps this page alive (hidden in <Activity>) after we
  // navigate to the new story. Reset when hidden, so coming back via a link or
  // the Back button shows a fresh form instead of a forever-spinner.
  useLayoutEffect(() => {
    return () => {
      if (navigatedAway.current) {
        navigatedAway.current = false;
        setPending(false);
        setName("");
        setError(null);
      }
    };
  }, []);

  async function start(leaderName: string) {
    const trimmed = leaderName.trim();
    if (trimmed.length < 2 || pending) return;
    setName(trimmed);
    setPending(true);
    setError(null);
    try {
      const { session } = await api.createSession(trimmed);
      navigatedAway.current = true;
      router.push(`/play/${session.id}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
      setPending(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void start(name);
  }

  return (
    <div className="space-y-4">
      <form onSubmit={onSubmit} className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor="leader" className="sr-only">
          Business leader
        </label>
        <input
          id="leader"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={LEADER_NAME_MAX}
          placeholder="Type a business leader, e.g. Tim Cook"
          autoComplete="off"
          disabled={pending}
          className="h-14 flex-1 rounded-xl border border-line bg-surface px-5 text-lg text-paper placeholder:text-faint focus:border-accent focus:outline-none disabled:opacity-60"
        />
        <Button type="submit" disabled={pending || name.trim().length < 2} className="h-14 px-7 text-base">
          Rewind time →
        </Button>
      </form>

      {pending ? (
        <LoadingLines
          lines={[
            `Researching ${name}'s career…`,
            "Pulling the archives…",
            "Finding the moments that mattered…",
          ]}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-faint">Try:</span>
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => void start(ex)}
              className="rounded-full border border-line px-3 py-1 text-xs text-muted transition hover:border-accent hover:text-paper"
            >
              {ex}
            </button>
          ))}
        </div>
      )}

      {error && <ErrorNote message={error} />}
    </div>
  );
}
