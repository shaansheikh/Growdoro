import { createHash } from "node:crypto";

export interface CompletedFocus {
  sessionId: string;
  startedAt: number;
  completedAt: number;
  durationMs: number;
}

export interface SharedTimer {
  status: "idle" | "running" | "paused";
  phase: "focus" | "break";
  endsAt: number | null;
  remainingMs: number;
  version: number;
}

export interface SharedSnapshot {
  timer: SharedTimer;
  history: CompletedFocus[];
  serverNow: number;
}

export const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function safeInteger(value: unknown, minimum = 0): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;
}

export function makeGrowdoroSessionId(owner: string, source: string) {
  const hash = createHash("sha256")
    .update("growdoro/shaanbot/session/v1\0")
    .update(owner.toLowerCase())
    .update("\0")
    .update(source.replace(/-/g, "").toLowerCase())
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x80;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16),
    hex.slice(16, 20), hex.slice(20)].join("-");
}

export function decodeSnapshot(payload: unknown): SharedSnapshot {
  if (!payload || typeof payload !== "object") throw new Error("Invalid timer snapshot");
  const { timer, history, serverNow } = payload as SharedSnapshot;
  if (!safeInteger(serverNow, 1) || !timer || !Array.isArray(history)
      || !["idle", "running", "paused"].includes(timer.status)
      || !["focus", "break"].includes(timer.phase)
      || !safeInteger(timer.version) || !safeInteger(timer.remainingMs)
      || (timer.status === "running" ? !safeInteger(timer.endsAt, 1) : timer.endsAt !== null)
      || history.length > 10000) throw new Error("Invalid timer snapshot");
  const records = history.filter((record) => {
    return record && typeof record.sessionId === "string" &&
      (/^[a-f0-9]{32}$/i.test(record.sessionId) || UUID.test(record.sessionId)) &&
      safeInteger(record.startedAt, 1) && safeInteger(record.completedAt, record.startedAt) &&
      record.completedAt <= serverNow && safeInteger(record.durationMs, 1000) &&
      record.durationMs <= 86400000 && record.completedAt - record.startedAt >= record.durationMs;
  });
  return {
    serverNow,
    timer: { status: timer.status, phase: timer.phase, endsAt: timer.endsAt,
      remainingMs: timer.remainingMs, version: timer.version },
    history: records.map(({sessionId, startedAt, completedAt, durationMs}) =>
      ({sessionId, startedAt, completedAt, durationMs})),
  };
}

export function pendingSessions(snapshot: SharedSnapshot, owner: string, since: number) {
  const rows = new Map<string, {
    id: string; fields: {
      sessionId: string; createdAt: number; completedAt: number;
      timeInSeconds: number; timeRemaining: number; paused: boolean; type: "focus";
    };
  }>();
  for (const session of snapshot.history) {
    if (session.completedAt < since) continue;
    const id = makeGrowdoroSessionId(owner, session.sessionId);
    rows.set(id, { id, fields: {
      sessionId: owner, createdAt: session.startedAt, completedAt: session.completedAt,
      timeInSeconds: Math.floor(session.durationMs / 1000), timeRemaining: 0,
      paused: false, type: "focus",
    } });
  }
  return [...rows.values()];
}
