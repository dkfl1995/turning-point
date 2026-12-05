type Level = "info" | "warn" | "error";

/** One JSON line per event: greppable in Vercel logs, parseable by any drain. */
export function log(level: Level, event: string, fields: Record<string, unknown> = {}): void {
  if (process.env.NODE_ENV === "test" && level !== "error") return;
  const line = JSON.stringify({ level, event, ts: new Date().toISOString(), ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export function errorFields(e: unknown): Record<string, unknown> {
  if (e instanceof Error) {
    const status = (e as { status?: unknown }).status;
    return { error: e.name, message: e.message, ...(typeof status === "number" ? { status } : {}) };
  }
  return { error: String(e) };
}
