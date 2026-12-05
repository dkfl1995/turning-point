import { AppError } from "@/domain/errors";
import { DecisionInput } from "@/domain/inputs";
import { toDTO } from "@/domain/types";
import { services } from "@/server/container";
import { clientKey, currentOwnerId, handle, json, parseBody, parseSessionId } from "@/server/http";

export const maxDuration = 60;

/** Submit the player's decision for the current round; AI writes what happens next. */
export async function POST(req: Request, ctx: RouteContext<"/api/sessions/[id]/decisions">) {
  return handle("POST /api/sessions/:id/decisions", async () => {
    const id = parseSessionId((await ctx.params).id);
    const { roundIndex, decision } = await parseBody(req, DecisionInput);
    const ownerId = await currentOwnerId();
    if (!ownerId) throw new AppError("NOT_FOUND", "Story not found.");
    const session = await services().game.decide(id, ownerId, roundIndex, decision, clientKey(req));
    return json({ session: toDTO(session) });
  });
}
