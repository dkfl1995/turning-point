import { io } from "next/cache";
import Link from "next/link";
import { services } from "@/server/container";
import { currentOwnerId } from "@/server/http";
import { errorFields, log } from "@/server/log";
import { Kicker } from "./ui";

// Date only: this renders on the server (UTC on Vercel), so a time of day would be misleading.
const dateFmt = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

/** Optional section: if the database is unavailable, hide it rather than break the landing page. */
async function loadStories(ownerId: string) {
  try {
    return await services().game.list(ownerId);
  } catch (e) {
    log("error", "story_list_failed", errorFields(e));
    return [];
  }
}

/** "Your stories": server-rendered from the owner cookie, so resuming needs no client fetch. */
export async function StoryList() {
  const ownerId = await currentOwnerId();
  if (!ownerId) return null;
  await io(); // request-time IO follows (the AWS SDK generates random request ids)
  const sessions = await loadStories(ownerId);
  if (sessions.length === 0) return null;

  return (
    <section className="space-y-4">
      <Kicker className="text-faint">Your stories</Kicker>
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/60">
        {sessions.map((s) => (
          <li key={s.id}>
            <Link
              href={`/play/${s.id}`}
              className="flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-raised"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-paper">{s.leaderName}</p>
                <p className="truncate text-sm text-muted">{s.momentTitle ?? "Choosing a moment"}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className={s.status === "finished" ? "text-xs font-semibold text-up" : "text-xs font-semibold text-accent"}>
                  {s.status === "finished" ? "Finished" : `Round ${Math.min(s.roundsPlayed + 1, s.maxRounds)}/${s.maxRounds}`}
                </p>
                <p className="text-xs text-faint">{dateFmt.format(new Date(s.updatedAt))}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
