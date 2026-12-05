import { io } from "next/cache";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PlayView } from "@/components/PlayView";
import { isAppError } from "@/domain/errors";
import { SessionIdParam } from "@/domain/inputs";
import { toDTO } from "@/domain/types";
import { services } from "@/server/container";
import { currentOwnerId } from "@/server/http";

async function findOwned(id: string, ownerId: string) {
  try {
    return await services().game.getOwned(id, ownerId);
  } catch (e) {
    if (isAppError(e) && e.code === "NOT_FOUND") return undefined;
    throw e;
  }
}

async function LoadPlay({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ownerId = await currentOwnerId();
  if (!ownerId || !SessionIdParam.safeParse(id).success) notFound();
  await io(); // request-time IO follows (the AWS SDK generates random request ids)
  const session = await findOwned(id, ownerId);
  if (!session) notFound();
  return <PlayView initial={toDTO(session)} />;
}

function Skeleton() {
  return (
    <div className="animate-pulse space-y-6" aria-hidden>
      <div className="h-3 w-40 rounded bg-line" />
      <div className="h-14 w-2/3 rounded bg-line" />
      <div className="h-48 rounded-2xl bg-surface" />
    </div>
  );
}

export default function PlayPage({ params }: PageProps<"/play/[id]">) {
  return (
    <Suspense fallback={<Skeleton />}>
      <LoadPlay params={params} />
    </Suspense>
  );
}
