import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PlayedRound, RealityCheckCard, StoryHeader } from "@/components/story";
import { Kicker } from "@/components/ui";
import { isAppError } from "@/domain/errors";
import { SessionIdParam } from "@/domain/inputs";
import { chosenTurningPoint, toDTO } from "@/domain/types";
import { services } from "@/server/container";

/** Public, read-only view of a story its owner chose to share. */
async function SharedStory({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!SessionIdParam.safeParse(id).success) notFound();
  await io(); // request-time IO follows (the AWS SDK generates random request ids)
  let session;
  try {
    session = await services().game.getShared(id);
  } catch (e) {
    if (isAppError(e) && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const dto = toDTO(session);

  return (
    <div className="space-y-10">
      <div className="space-y-3">
        <Kicker className="text-faint">A shared story</Kicker>
        <StoryHeader session={dto} moment={chosenTurningPoint(session)} />
      </div>
      {dto.rounds
        .filter((r) => r.outcome)
        .map((r) => (
          <PlayedRound key={r.index} round={r} />
        ))}
      {dto.realityCheck && <RealityCheckCard check={dto.realityCheck} leaderName={dto.leader.name} />}
      <div className="rounded-2xl border border-line bg-surface/60 p-6 text-center">
        <p className="font-display text-3xl">Think you&apos;d do better?</p>
        <Link
          href="/"
          className="mt-4 inline-flex rounded-xl bg-accent px-6 py-3 text-sm font-semibold text-ink hover:brightness-110"
        >
          Play your own turning point →
        </Link>
      </div>
    </div>
  );
}

export default function SharedPage({ params }: PageProps<"/s/[id]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-surface" />}>
      <SharedStory params={params} />
    </Suspense>
  );
}
