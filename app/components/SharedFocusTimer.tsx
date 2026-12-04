"use client";

import { useEffect, useRef, useState } from "react";
import type { SharedTimer } from "@/lib/shared-pomodoro";

type State = { timer: SharedTimer; serverNow: number; completedThrough: number };
type Action = "start" | "pause" | "resume" | "cancel";

const endpoint = "/api/shared-pomodoro";
const button = "rounded-md px-3 py-2 text-sm font-semibold border border-neutral-400 disabled:opacity-50";

export default function SharedFocusTimer({
  token, visible, enabled, canEnable, onEnable, onDisable,
}: {
  token: string; visible: boolean; enabled: boolean; canEnable: boolean;
  onEnable: () => void; onDisable: () => void;
}) {
  const [snapshot, setSnapshot] = useState<State | null>(null);
  const [remainingMs, setRemainingMs] = useState(0);
  const [minutes, setMinutes] = useState("25");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [online, setOnline] = useState(false);
  const requestRef = useRef<AbortController | null>(null);
  const latestRef = useRef(-1);
  const sinceRef = useRef(0);
  const versionRef = useRef(-1);

  useEffect(() => {
    if (!enabled) {
      setSnapshot(null);
      setOnline(false);
      setError("");
      latestRef.current = -1;
      versionRef.current = -1;
      return;
    }
    let stopped = false;
    const ctrl = new AbortController();
    requestRef.current = ctrl;
    async function iterate() {
      try {
        const data = await call(token, ctrl.signal);
        if (stopped) return;
        if (data.timer.version >= versionRef.current) {
          versionRef.current = data.timer.version;
          sinceRef.current = performance.now();
          setSnapshot(data);
          setRemainingMs(data.timer.remainingMs);
        }
        setOnline(true);
        if (data.completedThrough > 0 && data.completedThrough > latestRef.current) {
          const saved = await call(token, ctrl.signal, { action: "sync" });
          if (!stopped) latestRef.current = saved.completedThrough;
        }
        if (!stopped) setError("");
      } catch (err) {
        if (!stopped) {
          setOnline(false);
          setError(err instanceof Error ? err.message : "Could not reach the shared timer.");
        }
      } finally {
        if (!stopped) setTimeoutPoll();
      }
    }
    let next: ReturnType<typeof setTimeout>;
    function setTimeoutPoll() { next = setTimeout(iterate, 3500); }
    void iterate();
    return () => {
      stopped = true;
      clearTimeout(next);
      ctrl.abort();
      requestRef.current = null;
    };
  }, [enabled, token]);

  useEffect(() => {
    if (!snapshot) return;
    const { timer, serverNow } = snapshot;
    if (timer.status !== "running" || timer.endsAt === null) {
      setRemainingMs(timer.remainingMs);
      return;
    }
    const end = timer.endsAt;
    const received = sinceRef.current;
    const tick = () => setRemainingMs(Math.max(0, end - serverNow - (performance.now() - received)));
    tick();
    const interval = setInterval(tick, 200);
    return () => clearInterval(interval);
  }, [snapshot]);

  async function send(action: Action) {
    if (!snapshot || !online || working || !requestRef.current) return;
    const ctrl = requestRef.current;
    const durationMs = Number(minutes) * 60000;
    if (action === "start" && (!Number.isInteger(Number(minutes)) || durationMs < 60000 || durationMs > 7200000)) {
      setError("Enter a whole number from 1 to 120 minutes.");
      return;
    }
    setWorking(true);
    setError("");
    try {
      const updated = await call(token, ctrl.signal, {
        action, expectedVersion: snapshot.timer.version,
        ...(action === "start" ? { durationMs } : {}),
      });
      if (updated.timer.version >= versionRef.current) {
        versionRef.current = updated.timer.version;
        sinceRef.current = performance.now();
        setSnapshot(updated);
      }
    } catch (err) {
      if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : "Check the timer before trying again.");
    } finally {
      setWorking(false);
    }
  }

  if (!visible) return null;
  if (!enabled) return (
    <div className="px-4 pt-3">
      <button className={button} type="button" onClick={onEnable} disabled={!canEnable}>
        Use shared Pomodoro
      </button>
      {!canEnable && <p className="text-xs mt-1">Finish or stop the current Growdoro timer first.</p>}
    </div>
  );
  const status = snapshot?.timer.status ?? "idle";
  const seconds = Math.ceil(remainingMs / 1000);
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <section className="p-4 space-y-3" aria-label="Shared Pomodoro">
      <h2 className="font-semibold">Shared Pomodoro</h2>
      <p className="text-xs">This timer is shared with your Mac and other devices. Finished focus sessions appear in Growdoro’s Sessions and Packs tabs.</p>
      <div role="timer" className="text-4xl font-mono tabular-nums">{status === "idle" ? "—:—" : time}</div>
      <p role="status" className="text-sm">{error || (online ? {idle:"Ready",running:"Focusing",paused:"Paused"}[status] : "Connecting…")}</p>
      <div className="flex flex-wrap gap-2">
        {status === "idle" && <label className="text-sm">Minutes <input className="w-16 rounded border px-1"
          type="number" min={1} max={120} step={1} value={minutes} onChange={e => setMinutes(e.target.value)} /></label>}
        <button className={button} type="button" disabled={!online || working}
          onClick={() => void send(status === "idle" ? "start" : status === "running" ? "pause" : "resume")}>
          {status === "idle" ? "Start" : status === "running" ? "Pause" : "Resume"}
        </button>
        {status !== "idle" && <button className={button} type="button" disabled={!online || working}
          onClick={() => void send("cancel")}>Cancel</button>}
      </div>
      <button className="underline text-xs" type="button" onClick={onDisable} disabled={online && status !== "idle"}>
        Back to Growdoro’s local timer
      </button>
    </section>
  );
}

async function call(token: string, signal: AbortSignal, body?: object): Promise<State> {
  const response = await fetch(endpoint, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, ...(body ? {"Content-Type":"application/json"} : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    throw new Error(failure?.error ?? "Could not reach the shared timer.");
  }
  return response.json();
}
