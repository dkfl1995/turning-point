import { AppError } from "@/domain/errors";
import { ChooseMomentInput } from "@/domain/inputs";
import { toDTO } from "@/domain/types";
import { services } from "@/server/container";
import { clientKey, currentOwnerId, handle, json, parseBody, parseSessionId } from "@/server/http";

export const maxDuration = 60;

/** Pick a turning point; AI writes the opening scenario. */
export async function POST(req: Request, ctx: RouteContext<"/api/sessions/[id]/moment">) {
  return handle("POST /api/sessions/:id/moment", async () => {
    const id = parseSessionId((await ctx.params).id);
    const { turningPointId } = await parseBody(req, ChooseMomentInput);
    const ownerId = await currentOwnerId();
    if (!ownerId) throw new AppError("NOT_FOUND", "Story not found.");
    const session = await services().game.chooseMoment(id, ownerId, turningPointId, clientKey(req));
    return json({ session: toDTO(session) });
  });
}
