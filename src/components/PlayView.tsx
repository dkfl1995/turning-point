"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { DECISION_MAX, DECISION_MIN } from "@/domain/inputs";
import type { SessionDTO, TurningPoint } from "@/domain/types";
import { api, ApiError } from "@/lib/api-client";
import { LoadingLines } from "./LoadingLines";
import { PlayedRound, RealityCheckCard, RoundProgress, ScenarioCard, StoryHeader } from "./story";
import { Button, Card, cx, ErrorNote, Kicker } from "./ui";

type Action = "moment" | "decision" | "share" | "unshare" | "replay" | "delete";
type Failure = { message: string; action: Action; conflict: boolean };

const DECISION_LINES = [
  "The board is deliberating…",
  "Markets are reacting…",
  "Your rivals are making their move…",
  "Journalists are drafting tomorrow's headline…",
];
const FINAL_LINES = [
  "Writing the epilogue…",
  "Comparing your path with the real one…",
  "Consulting the history books…",
];

function toFailure(action: Action, e: unknown): Failure {
  return {
    action,
    message: e instanceof ApiError ? e.message : "Something went wrong. Please try again.",
    conflict: e instanceof ApiError && e.status === 409,
  };
}

export function PlayView({ initial }: { initial: SessionDTO }) {
  const router = useRouter();
  const decisionId = useId(); // hidden (Activity) pages stay in the DOM: no hard-coded ids
  const [session, setSession] = useState(initial);
  const [pending, setPending] = useState<Action | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState(false);

  const moment = session.turningPoints.find((tp) => tp.id === session.chosenTurningPointId);
  const played = session.rounds.filter((r) => r.outcome).length;
  const current = session.status === "deciding" ? session.rounds.at(-1) : undefined;
  const isFinalRound = session.rounds.length >= session.maxRounds;

  // After each AI step, bring the *result* into view (not the bottom of the
  // page) and move focus there so screen readers announce it.
  const focusNext = useRef<"scenario" | "outcome" | null>(null);
  const scenarioRef = useRef<HTMLElement>(null);
  const outcomeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const el = target === "scenario" ? scenarioRef.current : outcomeRef.current;
    if (!el) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    el.focus({ preventScroll: true });
  }, [session]);

  // Like the home form: when we navigate away (replay, delete) this page is
  // kept hidden in <Activity>; reset so coming back doesn't show a stuck spinner.
  const navigatedAway = useRef(false);
  useLayoutEffect(() => {
    return () => {
      if (navigatedAway.current) {
        navigatedAway.current = false;
        setPending(null);
        setError(null);
      }
    };
  }, []);

  async function run(action: Action, fn: () => Promise<void>) {
    setPending(action);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(toFailure(action, e));
    } finally {
      setPending(null);
    }
  }

  async function reload() {
    const res = await api.getSession(session.id);
    // The round we were answering was already played (double submit, other tab).
    if (res.session.rounds.length !== session.rounds.length) setDraft("");
    setSession(res.session);
  }

  function choose(tp: TurningPoint) {
    setPickedId(tp.id);
    void run("moment", async () => {
      const res = await api.chooseMoment(session.id, tp.id);
      focusNext.current = "scenario";
      setSession(res.session);
    });
  }

  function decide() {
    if (!current) return;
    const decision = draft.trim();
    if (decision.length < DECISION_MIN) return;
    const roundIndex = current.index;
    void run("decision", async () => {
      const res = await api.decide(session.id, roundIndex, decision);
      focusNext.current = "outcome";
      setSession(res.session);
      setDraft("");
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      decide();
    }
  }

  function share() {
    void run("share", async () => {
      const res = session.shared ? { session } : await api.setShared(session.id, true);
      setSession(res.session);
      const url = `${window.location.origin}/s/${session.id}`;
      try {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } catch {
        window.prompt("Copy this link:", url);
      }
    });
  }

  function unshare() {
    void run("unshare", async () => {
      const res = await api.setShared(session.id, false);
      setSession(res.session);
    });
  }

  /** Navigating actions keep `pending` until the page is hidden, so they can't be double-clicked. */
  async function leaveVia(action: Action, fn: () => Promise<string>) {
    setPending(action);
    setError(null);
    try {
      const href = await fn();
      navigatedAway.current = true;
      router.push(href);
      if (action === "delete") router.refresh(); // drop the deleted story from "Your stories"
    } catch (e) {
      setError(toFailure(action, e));
      setPending(null);
    }
  }

  function replay() {
    void leaveVia("replay", async () => `/play/${(await api.forkSession(session.id)).session.id}`);
  }

  function remove() {
    if (!window.confirm("Delete this story? This can't be undone.")) return;
    void leaveVia("delete", async () => {
      await api.deleteSession(session.id);
      return "/";
    });
  }

  // Runs at click time, so retrying a decision sends the *current* draft, not the one that failed.
  function retry(f: Failure) {
    if (f.conflict) return void run(f.action, reload);
    switch (f.action) {
      case "moment": {
        const tp = session.turningPoints.find((t) => t.id === pickedId);
        return tp && choose(tp);
      }
      case "decision":
        return decide();
      case "share":
        return share();
      case "unshare":
        return unshare();
      case "replay":
        return replay();
      case "delete":
        return remove();
    }
  }

  const latestPlayed = played - 1;

  return (
    <div className="space-y-10">
      <div className="space-y-6">
        <StoryHeader session={session} moment={moment} />
        {session.status !== "choosing" && <RoundProgress played={played} total={session.maxRounds} />}
      </div>

      {session.status === "choosing" && (
        <section className="space-y-4">
          <div className="space-y-1">
            <Kicker className="text-faint">Choose your moment</Kicker>
            <p className="text-muted">Real turning points from {session.leader.name}&apos;s career. Where do you step in?</p>
          </div>
          <div className="grid gap-3">
            {session.turningPoints.map((tp) => {
              const isPicked = pickedId === tp.id && pending === "moment";
              return (
                <button
                  key={tp.id}
                  onClick={() => choose(tp)}
                  disabled={pending !== null}
                  className={cx(
                    "group flex gap-5 rounded-2xl border bg-surface/80 p-5 text-left transition",
                    "focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-wait",
                    isPicked ? "border-accent" : "border-line hover:border-accent/60 hover:bg-raised",
                    pending !== null && !isPicked && "opacity-50",
                  )}
                >
                  <span className="font-display text-3xl leading-none text-accent">{tp.year}</span>
                  <span className="space-y-1">
                    <span className="block font-semibold text-paper">{tp.title}</span>
                    <span className="block text-sm text-muted">{tp.teaser}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {pending === "moment" && (
            <LoadingLines lines={["Setting the scene…", "Gathering the people in the room…", "Checking the numbers…"]} />
          )}
        </section>
      )}

      {session.rounds.map((round) =>
        round.decision !== undefined ? (
          <PlayedRound
            key={round.index}
            round={round}
            outcomeRef={round.index === latestPlayed ? outcomeRef : undefined}
          />
        ) : (
          <section key={round.index} ref={scenarioRef} tabIndex={-1} className="scroll-mt-6 space-y-4 outline-none">
            <ScenarioCard scenario={round.scenario} roundNumber={round.index + 1} />
            <Card className="space-y-3">
              <label htmlFor={decisionId} className="block text-sm font-semibold text-paper">
                You are {session.leader.name}. What do you do?
              </label>
              <textarea
                id={decisionId}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeyDown}
                maxLength={DECISION_MAX}
                rows={4}
                disabled={pending !== null}
                placeholder="Write your decision in your own words. Be specific: who you call, what you announce, what you risk."
                className="w-full resize-y rounded-xl border border-line bg-ink/60 p-4 text-paper placeholder:text-faint focus:border-accent focus:outline-none disabled:opacity-60"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-faint">
                  {draft.length}/{DECISION_MAX} · ⌘/Ctrl + Enter to submit
                </span>
                <Button onClick={decide} disabled={pending !== null || draft.trim().length < DECISION_MIN}>
                  {isFinalRound ? "Make the final call" : "Make the call"}
                </Button>
              </div>
              {pending === "decision" && <LoadingLines lines={isFinalRound ? FINAL_LINES : DECISION_LINES} />}
            </Card>
          </section>
        ),
      )}

      {session.status === "finished" && session.realityCheck && (
        <section className="space-y-6">
          <RealityCheckCard check={session.realityCheck} leaderName={session.leader.name} />
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={share} disabled={pending !== null}>
              {copied ? "Link copied ✓" : session.shared ? "Copy share link" : "Share this story"}
            </Button>
            <Button variant="ghost" onClick={replay} disabled={pending !== null}>
              Play another {session.leader.name} moment
            </Button>
            <Link
              href="/"
              className="inline-flex items-center rounded-xl px-4 py-3 text-sm font-semibold text-muted hover:text-paper"
            >
              Try a different leader
            </Link>
          </div>
          {session.shared && (
            <p className="text-sm text-muted">
              Anyone with the link can read this story.{" "}
              <button
                onClick={unshare}
                disabled={pending !== null}
                className="font-semibold text-paper underline-offset-4 hover:underline disabled:opacity-60"
              >
                Stop sharing
              </button>
            </p>
          )}
          {pending === "replay" && <LoadingLines lines={["Rewinding the tape…", "Setting up the turning points…"]} />}
        </section>
      )}

      {error && <ErrorNote message={error.message} onRetry={() => retry(error)} />}

      <div className="border-t border-line pt-6">
        <button
          onClick={remove}
          disabled={pending !== null}
          className="text-xs text-faint underline-offset-4 hover:text-down hover:underline disabled:opacity-60"
        >
          Delete this story
        </button>
      </div>
    </div>
  );
}
