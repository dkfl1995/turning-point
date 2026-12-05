import { AppError } from "@/domain/errors";
import { toDTO } from "@/domain/types";
import { services } from "@/server/container";
import { assertNotCrossSite, currentOwnerId, handle, json, parseSessionId } from "@/server/http";

/** "Play another moment": new story for the same leader, reusing the researched turning points. */
export async function POST(req: Request, ctx: RouteContext<"/api/sessions/[id]/fork">) {
  return handle("POST /api/sessions/:id/fork", async () => {
    assertNotCrossSite(req);
    const id = parseSessionId((await ctx.params).id);
    const ownerId = await currentOwnerId();
    if (!ownerId) throw new AppError("NOT_FOUND", "Story not found.");
    const session = await services().game.fork(id, ownerId);
    return json({ session: toDTO(session) }, 201);
  });
}
