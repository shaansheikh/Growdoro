import { init } from "@instantdb/admin";
import { NextResponse } from "next/server";
import { decodeSnapshot, pendingSessions, UUID } from "@/lib/shared-pomodoro";

const actions = new Set(["start", "pause", "resume", "cancel"]);

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function configuration() {
  const owner = process.env.SHAANBOT_POMODORO_GROWDORO_USER_ID;
  const syncFrom = Date.parse(process.env.SHAANBOT_POMODORO_SYNC_FROM || "");
  const appId = process.env.NEXT_PUBLIC_INSTANT_APP_ID;
  const adminToken = process.env.INSTANT_APP_ADMIN_TOKEN;
  const backendToken = process.env.SHAANBOT_POMODORO_API_TOKEN;
  let url: URL;
  try {
    url = new URL(process.env.SHAANBOT_POMODORO_ORIGIN || "");
  } catch {
    return null;
  }
  const devLoopback = url.protocol === "http:" && url.hostname === "127.0.0.1";
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      (!devLoopback && (url.protocol !== "https:" || !backendToken)) ||
      !owner || !UUID.test(owner) || !Number.isFinite(syncFrom) || !appId || !adminToken) return null;

  return { owner, syncFrom, origin: url.origin, appId, adminToken, backendToken };
}

async function handle(request: Request) {
  const cfg = configuration();
  if (!cfg) return json({ error: "Shared timer is not configured on this Growdoro server." }, 503);
  const auth = /^Bearer ([^\s,]+)$/.exec(request.headers.get("Authorization") || "");
  if (!auth || auth[1].length > 2048) return json({ error: "Sign in to Growdoro first." }, 401);
  // Both sites keep their own authentication. Never forward the InstantDB session
  // token to Shaanbot, or return either server credential to the browser.
  const db = init({ appId: cfg.appId, adminToken: cfg.adminToken });
  try {
    const user = await db.auth.verifyToken(auth[1]);
    if (user.id.toLowerCase() !== cfg.owner.toLowerCase()) return json({ error: "This Growdoro account is not paired." }, 403);
  } catch {
    return json({ error: "Could not verify the Growdoro sign-in." }, 401);
  }

  let sync = false;
  let command: { action: string; expectedVersion: number; durationMs?: number } | undefined;
  if (request.method === "POST") {
    if (!request.headers.get("Content-Type")?.startsWith("application/json")) {
      return json({ error: "Expected JSON." }, 415);
    }
    try {
      const raw = await request.text();
      if (raw.length > 1024) return json({ error: "Command too large." }, 413);
      const body = JSON.parse(raw);
      if (body?.action === "sync") {
        sync = true;
      } else {
        if (!actions.has(body?.action) || !Number.isSafeInteger(body.expectedVersion)
            || body.expectedVersion < 0 ||
            (body.action === "start" && (!Number.isSafeInteger(body.durationMs)
              || body.durationMs < 60000 || body.durationMs > 7200000))) {
          return json({ error: "Invalid timer command." }, 400);
        }
        command = { action: body.action, expectedVersion: body.expectedVersion };
        if (body.action === "start") command.durationMs = body.durationMs;
      }
    } catch {
      return json({ error: "Invalid JSON." }, 400);
    }
  }

  try {
    const upstream = await fetch(cfg.origin + (command ? "/api/pomodoro/commands" : "/api/pomodoro/state"), {
      method: command ? "POST" : "GET",
      headers: {
        ...(cfg.backendToken ? { Authorization: `Bearer ${cfg.backendToken}` } : {}),
        ...(command ? { "Content-Type": "application/json" } : {}),
      },
      ...(command ? { body: JSON.stringify(command) } : {}),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (command && upstream.status === 409) return json({ error: "The timer changed. Refresh and try again." }, 409);
    if (!upstream.ok) return json({ error: "Shaanbot timer is unavailable." }, 502);
    const snapshot = decodeSnapshot(await upstream.json());
    if (sync) {
      const rows = pendingSessions(snapshot, cfg.owner.toLowerCase(), cfg.syncFrom);
      for (let i = 0; i < rows.length; i += 100) {
        const batch = rows.slice(i, i + 100);
        const existing = await db.query({ sessions: { $: { where: { id: { $in: batch.map(row => row.id) } } } } });
        const done = new Set(existing.sessions.map(session => session.id));
        const missing = batch.filter(row => !done.has(row.id));
        // An overlapping sync may create the same IDs twice, but not two rows.
        // These writes never set or clear rewardsClaimedAt or touch any blocks.
        if (missing.length) await db.transact(missing.map(({id, fields}) =>
          db.tx.sessions[id].update(fields).link({ user: cfg.owner.toLowerCase() })));
      }
    }
    // The user can view all prior Growdoro sessions via its existing history UI.
    const newest = snapshot.history.reduce((latest, s) => s.completedAt > latest ? s.completedAt : latest, 0);
    return json({ timer: snapshot.timer, serverNow: snapshot.serverNow, completedThrough: newest });
  } catch {
    return json({ error: "Could not read the shared timer or sync Growdoro history." }, 502);
  }
}

export const GET = handle;
export const POST = handle;
