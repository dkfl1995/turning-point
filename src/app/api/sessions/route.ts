import { CreateSessionInput } from "@/domain/inputs";
import { toDTO } from "@/domain/types";
import { clientKey } from "@/server/client-key";
import { services } from "@/server/container";
import { currentOwnerId, ensureOwnerId, handle, json, parseBody } from "@/server/http";

export const maxDuration = 60;

/** List the caller's stories (newest first). */
export async function GET() {
  return handle("GET /api/sessions", async () => {
    const ownerId = await currentOwnerId();
    const sessions = ownerId ? await services().game.list(ownerId) : [];
    return json({ sessions });
  });
}

/** Start a story: AI finds 2-3 real turning points for the leader. */
export async function POST(req: Request) {
  return handle("POST /api/sessions", async () => {
    const { leaderName } = await parseBody(req, CreateSessionInput);
    const ownerId = await ensureOwnerId();
    const { game, ipKeySecret } = services();
    const session = await game.createSession(ownerId, leaderName, clientKey(req, ipKeySecret));
    return json({ session: toDTO(session) }, 201);
  });
}
