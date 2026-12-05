import type { SessionDTO } from "@/domain/types";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Network error. Check your connection and try again.", "NETWORK", 0);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = data?.error;
    throw new ApiError(err?.message ?? `Request failed (${res.status}).`, err?.code ?? "UNKNOWN", res.status);
  }
  return data as T;
}

type SessionResponse = { session: SessionDTO };

export const api = {
  createSession: (leaderName: string) => request<SessionResponse>("POST", "/api/sessions", { leaderName }),
  getSession: (id: string) => request<SessionResponse>("GET", `/api/sessions/${id}`),
  chooseMoment: (id: string, turningPointId: string) =>
    request<SessionResponse>("POST", `/api/sessions/${id}/moment`, { turningPointId }),
  decide: (id: string, roundIndex: number, decision: string) =>
    request<SessionResponse>("POST", `/api/sessions/${id}/decisions`, { roundIndex, decision }),
  setShared: (id: string, shared: boolean) =>
    request<SessionResponse>("PUT", `/api/sessions/${id}/share`, { shared }),
  forkSession: (id: string) => request<SessionResponse>("POST", `/api/sessions/${id}/fork`),
  deleteSession: (id: string) => request<void>("DELETE", `/api/sessions/${id}`),
};
