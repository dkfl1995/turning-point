import type { Consequence, Outcome, RealityCheck, Round, Scenario, SessionDTO, TurningPoint } from "@/domain/types";
import type { Ref } from "react";
import { Card, cx, Kicker, Prose } from "./ui";

/** Presentational story blocks shared by the live game and the public share page. */

export function StoryHeader({ session, moment }: { session: SessionDTO; moment?: TurningPoint }) {
  return (
    <header className="space-y-3">
      <Kicker>
        {session.leader.role || session.leader.company}
        {moment && ` · ${moment.year}`}
      </Kicker>
      <h1 className="font-display text-5xl leading-[1.05] tracking-tight sm:text-6xl">{session.leader.name}</h1>
      {moment ? (
        <p className="text-lg text-muted">
          <span className="text-paper">{moment.title}.</span> {moment.teaser}
        </p>
      ) : (
        <p className="text-lg text-muted">{session.leader.summary}</p>
      )}
    </header>
  );
}

export function RoundProgress({ played, total }: { played: number; total: number }) {
  return (
    <div className="flex items-center gap-3" aria-label={`Round ${Math.min(played + 1, total)} of ${total}`}>
      <div className="flex gap-1.5">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={cx(
              "h-1.5 w-8 rounded-full transition-colors",
              i < played ? "bg-accent" : i === played ? "bg-accent/40" : "bg-line",
            )}
          />
        ))}
      </div>
      <span className="text-xs text-faint">
        {played >= total ? "Story complete" : `Round ${played + 1} of ${total}`}
      </span>
    </div>
  );
}

export function ScenarioCard({ scenario, roundNumber }: { scenario: Scenario; roundNumber: number }) {
  return (
    <Card className="animate-rise space-y-5">
      <div className="space-y-1">
        <Kicker className="text-faint">Round {roundNumber}</Kicker>
        <h2 className="font-display text-3xl leading-tight">{scenario.title}</h2>
      </div>
      <Prose text={scenario.narrative} />
      {scenario.stakes.length > 0 && (
        <ul className="space-y-1.5 border-l-2 border-accent/50 pl-4 text-sm text-muted">
          {scenario.stakes.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      )}
      <p className="text-lg font-medium text-paper">{scenario.question}</p>
    </Card>
  );
}

export function DecisionQuote({ decision }: { decision: string }) {
  return (
    <div className="animate-rise ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-accent-soft px-5 py-4">
      <Kicker className="mb-1">Your call</Kicker>
      <p className="whitespace-pre-line text-paper">{decision}</p>
    </div>
  );
}

/** Arrow = which way the metric moved; color = good or bad for you ("Regulatory scrutiny ▲" is red). */
function ConsequenceChip({ c }: { c: Consequence }) {
  const icon = c.direction === "up" ? "▲" : c.direction === "down" ? "▼" : "●";
  // Stories saved before `effect` existed: fall back to the old up = good reading.
  const effect = c.effect ?? (c.direction === "up" ? "good" : c.direction === "down" ? "bad" : "mixed");
  const moved = c.direction === "neutral" ? "unchanged" : c.direction;
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium",
        effect === "good" && "border-up/40 bg-up/10 text-up",
        effect === "bad" && "border-down/40 bg-down/10 text-down",
        effect === "mixed" && "border-line bg-raised text-muted",
      )}
    >
      <span aria-hidden className="text-[0.6rem]">
        {icon}
      </span>
      {c.label}
      <span className="sr-only">
        {moved}, {effect === "mixed" ? "mixed" : effect} for you
      </span>
    </span>
  );
}

export function OutcomeCard({ outcome }: { outcome: Outcome }) {
  return (
    <Card className="animate-rise space-y-4 border-paper/10 bg-raised/80">
      <Kicker className="text-faint">What happens next</Kicker>
      <h3 className="font-display text-2xl italic leading-snug sm:text-3xl">“{outcome.headline}”</h3>
      <Prose text={outcome.narrative} />
      <div className="flex flex-wrap gap-2">
        {outcome.consequences.map((c, i) => (
          <ConsequenceChip key={i} c={c} />
        ))}
      </div>
    </Card>
  );
}

/** `outcomeRef` marks the outcome as the place to move focus after a decision. */
export function PlayedRound({ round, outcomeRef }: { round: Round; outcomeRef?: Ref<HTMLDivElement> }) {
  return (
    <section className="space-y-4">
      <ScenarioCard scenario={round.scenario} roundNumber={round.index + 1} />
      {round.decision !== undefined && <DecisionQuote decision={round.decision} />}
      {round.outcome && (
        <div ref={outcomeRef} tabIndex={outcomeRef ? -1 : undefined} className="scroll-mt-6 outline-none">
          <OutcomeCard outcome={round.outcome} />
        </div>
      )}
    </section>
  );
}

export function RealityCheckCard({ check, leaderName }: { check: RealityCheck; leaderName: string }) {
  return (
    <Card className="animate-rise space-y-6 border-accent/40">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <Kicker>Reality check</Kicker>
          <h2 className="font-display text-4xl leading-tight">{check.archetype}</h2>
        </div>
        <div className="text-right">
          <p className="font-display text-5xl leading-none text-accent">{check.alignmentScore}%</p>
          <p className="text-xs text-muted">aligned with the real {leaderName}</p>
        </div>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden>
        <div className="h-full rounded-full bg-accent" style={{ width: `${check.alignmentScore}%` }} />
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-paper">What really happened</h3>
        <Prose text={check.whatReallyHappened} className="text-sm" />
        <p className="text-xs text-faint">Summarised by AI from public history. It can get details wrong.</p>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-paper">How you compare</h3>
        <Prose text={check.comparison} className="text-sm" />
      </div>
      <blockquote className="border-l-2 border-accent pl-4 font-display text-xl italic text-paper">
        {check.lesson}
      </blockquote>
    </Card>
  );
}
