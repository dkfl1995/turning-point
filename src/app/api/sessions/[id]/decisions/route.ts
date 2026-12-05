import { AppError } from "@/domain/errors";
import { DecisionInput } from "@/domain/inputs";
import { toDTO } from "@/domain/types";
import { clientKey } from "@/server/client-key";
import { services } from "@/server/container";
import { currentOwnerId, handle, json, parseBody, parseSessionId } from "@/server/http";

export const maxDuration = 60;

/** Submit the player's decision for the current round; AI writes what happens next. */
export async function POST(req: Request, ctx: RouteContext<"/api/sessions/[id]/decisions">) {
  return handle("POST /api/sessions/:id/decisions", async () => {
    const id = parseSessionId((await ctx.params).id);
    const { roundIndex, decision } = await parseBody(req, DecisionInput);
    const ownerId = await currentOwnerId();
    if (!ownerId) throw new AppError("NOT_FOUND", "Story not found.");
    const { game, ipKeySecret } = services();
    const session = await game.decide(id, ownerId, roundIndex, decision, clientKey(req, ipKeySecret));
    return json({ session: toDTO(session) });
  });
}
