import { AppError } from "@/domain/errors";
import { ChooseMomentInput } from "@/domain/inputs";
import { toDTO } from "@/domain/types";
import { clientKey } from "@/server/client-key";
import { services } from "@/server/container";
import { currentOwnerId, handle, json, parseBody, parseSessionId } from "@/server/http";

export const maxDuration = 60;

/** Pick a turning point; AI writes the opening scenario. */
export async function POST(req: Request, ctx: RouteContext<"/api/sessions/[id]/moment">) {
  return handle("POST /api/sessions/:id/moment", async () => {
    const id = parseSessionId((await ctx.params).id);
    const { turningPointId } = await parseBody(req, ChooseMomentInput);
    const ownerId = await currentOwnerId();
    if (!ownerId) throw new AppError("NOT_FOUND", "Story not found.");
    const { game, ipKeySecret } = services();
    const session = await game.chooseMoment(id, ownerId, turningPointId, clientKey(req, ipKeySecret));
    return json({ session: toDTO(session) });
  });
}
