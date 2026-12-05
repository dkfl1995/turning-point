import type { Scenario } from "@/domain/types";
import type { DecisionContext, MomentContext, StoryEngine } from "./engine";
import type { AdvanceOutput, ConcludeOutput, TurningPointsOutput } from "./schemas";

/**
 * Deterministic narrator for local development, tests and CI: no API key,
 * no network, same input -> same output. Names containing "nobody" or digits
 * are treated as unknown so the rejection path can be exercised too.
 */
export class MockStoryEngine implements StoryEngine {
  readonly name = "mock";

  constructor(private readonly delayMs = 0) {}

  private async pause() {
    if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
  }

  async suggestTurningPoints(leaderName: string): Promise<TurningPointsOutput> {
    await this.pause();
    const name = leaderName
      .trim()
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" ");

    if (/nobody|\d/i.test(name)) {
      return {
        recognized: false,
        reason: `We couldn't find a well-known business leader called "${leaderName}". Try someone like Satya Nadella.`,
        leader: { name: "", company: "", role: "", summary: "" },
        turningPoints: [],
      };
    }

    return {
      recognized: true,
      reason: "",
      leader: {
        name,
        company: `${name.split(" ")[0]} Industries`,
        role: `CEO of ${name.split(" ")[0]} Industries`,
        summary: `${name} is a (mock) business leader known for bold bets.`,
      },
      turningPoints: [
        { title: "The risky pivot", year: "2001", teaser: "Revenue is falling. Do you bet the company on an unproven product?" },
        { title: "The hostile bid", year: "2009", teaser: "A rival offers to buy you out at a premium. Sell, or fight?" },
        { title: "The global expansion", year: "2015", teaser: "Asia is booming, but your core market needs you. Where do you go?" },
      ],
    };
  }

  private scenario(round: number, ctx: MomentContext): Scenario {
    return {
      title: `Round ${round}: ${ctx.turningPoint.title}`,
      narrative: `It is ${ctx.turningPoint.year}. You are ${ctx.leader.name}, and the boardroom is silent.\n\nEveryone is waiting for your call on round ${round}.`,
      stakes: ["Market share", "Team morale", "Your reputation"],
      question: `What do you do in round ${round}?`,
    };
  }

  async openScenario(ctx: MomentContext): Promise<Scenario> {
    await this.pause();
    return this.scenario(1, ctx);
  }

  private outcome(ctx: DecisionContext) {
    const bold = /\b(invest|launch|buy|fight|expand|bet)\b/i.test(ctx.decision);
    return {
      headline: bold ? `${ctx.leader.name} Goes All In` : `${ctx.leader.name} Plays It Safe`,
      narrative: `You decided: "${ctx.decision.slice(0, 80)}". The market reacts within hours.`,
      consequences: [
        bold
          ? { label: "Investor confidence", direction: "up" as const, effect: "good" as const }
          : { label: "Investor confidence", direction: "neutral" as const, effect: "mixed" as const },
        bold
          ? { label: "Cash reserves", direction: "down" as const, effect: "bad" as const }
          : { label: "Cash reserves", direction: "up" as const, effect: "good" as const },
      ],
    };
  }

  async advance(ctx: DecisionContext): Promise<AdvanceOutput> {
    await this.pause();
    return { outcome: this.outcome(ctx), nextScenario: this.scenario(ctx.rounds.length + 1, ctx) };
  }

  async conclude(ctx: DecisionContext): Promise<ConcludeOutput> {
    await this.pause();
    return {
      outcome: this.outcome(ctx),
      realityCheck: {
        whatReallyHappened: `In reality, ${ctx.leader.name} took a measured path at "${ctx.turningPoint.title}".`,
        comparison: "You moved faster than the real leader did.",
        archetype: "The Bold Experimenter",
        alignmentScore: 64,
        lesson: "Speed is a strategy, but so is patience.",
      },
    };
  }
}
