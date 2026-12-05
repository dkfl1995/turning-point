import { AppError } from "@/domain/errors";
import { ShareInput } from "@/domain/inputs";
import { toDTO } from "@/domain/types";
import { services } from "@/server/container";
import { currentOwnerId, handle, json, parseBody, parseSessionId } from "@/server/http";

/** Turn the public read-only link on or off. Idempotent, hence PUT. */
export async function PUT(req: Request, ctx: RouteContext<"/api/sessions/[id]/share">) {
  return handle("PUT /api/sessions/:id/share", async () => {
    const id = parseSessionId((await ctx.params).id);
    const { shared } = await parseBody(req, ShareInput);
    const ownerId = await currentOwnerId();
    if (!ownerId) throw new AppError("NOT_FOUND", "Story not found.");
    const session = await services().game.setShared(id, ownerId, shared);
    return json({ session: toDTO(session) });
  });
}
