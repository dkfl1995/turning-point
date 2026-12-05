import { AppError } from "@/domain/errors";
import { toDTO } from "@/domain/types";
import { services } from "@/server/container";
import { assertNotCrossSite, currentOwnerId, handle, json, parseSessionId } from "@/server/http";

export async function GET(_req: Request, ctx: RouteContext<"/api/sessions/[id]">) {
  return handle("GET /api/sessions/:id", async () => {
    const id = parseSessionId((await ctx.params).id);
    const ownerId = await currentOwnerId();
    if (!ownerId) throw new AppError("NOT_FOUND", "Story not found.");
    const session = await services().game.getOwned(id, ownerId);
    return json({ session: toDTO(session) });
  });
}

export async function DELETE(req: Request, ctx: RouteContext<"/api/sessions/[id]">) {
  return handle("DELETE /api/sessions/:id", async () => {
    assertNotCrossSite(req);
    const id = parseSessionId((await ctx.params).id);
    const ownerId = await currentOwnerId();
    if (!ownerId) throw new AppError("NOT_FOUND", "Story not found.");
    await services().game.delete(id, ownerId);
    return new Response(null, { status: 204 });
  });
}
