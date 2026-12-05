import { Suspense } from "react";
import { StartForm } from "@/components/StartForm";
import { StoryList } from "@/components/StoryList";
import { Kicker } from "@/components/ui";

export default function Home() {
  return (
    <div className="space-y-16">
      <section className="space-y-8">
        <div className="space-y-5">
          <Kicker>A business history simulator</Kicker>
          <h1 className="font-display text-6xl leading-[0.95] tracking-tight sm:text-7xl">
            What would <em className="text-accent">you</em> have done?
          </h1>
          <p className="max-w-xl text-lg text-muted">
            Step into the shoes of a famous business leader at the moment that defined their career. Make the
            call in your own words, and watch history bend.
          </p>
        </div>
        <StartForm />
      </section>

      <section className="grid gap-6 text-sm text-muted sm:grid-cols-3">
        {[
          ["01", "Pick a leader", "AI finds 2-3 real turning points from their career."],
          ["02", "Make the call", "Read the situation, then write what you would do."],
          ["03", "Face the fallout", "See the consequences, then how the real story went."],
        ].map(([n, title, body]) => (
          <div key={n} className="space-y-1 border-t border-line pt-4">
            <p className="font-mono text-xs text-faint">{n}</p>
            <p className="font-medium text-paper">{title}</p>
            <p>{body}</p>
          </div>
        ))}
      </section>

      <Suspense fallback={null}>
        <StoryList />
      </Suspense>
    </div>
  );
}
