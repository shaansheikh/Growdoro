import { BLOCK_TYPES } from "./blocks.js";
import { GardenBoard, spriteUrl } from "./renderer.js";

const $ = id => document.getElementById(id);
const storageKey = "growdoro-shaanbot-owner-token";
const session = (() => { try { return sessionStorage; } catch { return null; } })();
let token = session?.getItem(storageKey) || "";
let generation = 0, online = false, busy = false, refreshing = false;
let timerState = null, gardenState = null, sampledAt = 0, inventoryType = null;
let inventoryStamp = "", packsStamp = "", historyStamp = "";
const api = "/api/pomodoro";
const feedback = message => { $("feedback").textContent = message; };

const board = new GardenBoard($("board"), ({x,y,z}) => {
  $("x").value = x; $("y").value = y; $("z").value = z;
  renderBoard();
});
$("out").addEventListener("click", () => board.scale(0.8));
$("in").addEventListener("click", () => board.scale(1.25));
$("center").addEventListener("click", () => board.center());
for (const id of ["x","y","z"]) $(id).addEventListener("input", renderBoard);

function coordinates() {
  const position = {};
  for (const id of ["x","y","z"]) {
    position[id] = $(id).valueAsNumber;
    if (!$(id).validity.valid || !Number.isInteger(position[id])) return null;
  }
  return position;
}

function tileAt(selection) {
  return selection && gardenState?.placements.find(
    item => item.x === selection.x && item.y === selection.y && item.z === selection.z);
}

function renderBoard() {
  const selected = coordinates();
  const occupied = tileAt(selected);
  board.set(gardenState?.placements || [], selected);
  $("place").disabled = !online || busy || !selected || !!occupied || !inventoryType ||
    !(gardenState?.inventory[inventoryType] > 0);
  $("remove").disabled = !online || busy || !occupied;
}

function setConnection(error = null) {
  online = !error;
  $("connection").textContent = error?.status === 401
    ? "Token required. Open Connection settings."
    : error ? "Disconnected · controls paused" : "Synced with Shaanbot";
  if (error?.status === 401) $("connection-box").open = true;
  if (error?.status === 401 && (timerState || gardenState)) {
    // Do not continue exposing the previous owner's data after an auth failure.
    clearState();
  }
  renderControls();
}

function clearState() {
  timerState = null; gardenState = null;
  inventoryStamp = ""; packsStamp = ""; historyStamp = "";
  inventoryType = null;
  if ($("rewards").open) $("rewards").close();
  renderControls();
}

function format(ms) {
  const seconds = Math.ceil(Math.max(0,ms) / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2,"0");
}

function timerTick() {
  const timer = timerState?.timer;
  if (!timer || timer.status === "idle") {
    $("countdown").textContent = "—:—";
    $("timer-status").textContent = timer ? "Ready to focus" : "Waiting for timer";
    return;
  }
  let remaining = timer.remainingMs;
  if (timer.status === "running") remaining = timer.endsAt - timerState.serverNow - (performance.now() - sampledAt);
  $("countdown").textContent = format(remaining);
  $("timer-status").textContent = timer.status === "paused" ? "Paused" :
    remaining > 0 ? "Focus session running" : "Finishing…";
}

function renderControls() {
  const status = timerState?.timer.status;
  $("toggle").textContent = status === "running" ? "Pause" : status === "paused" ? "Resume" : "Start";
  $("toggle").disabled = !online || busy || !status;
  $("duration").hidden = status === "running" || status === "paused";
  $("cancel").hidden = status !== "running" && status !== "paused";
  $("cancel").disabled = !online || busy;
  renderBoard();
  renderInventory();
  renderPacks();
  renderHistory();
  timerTick();
}

function make(tag,value) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}

function blockImage(type) {
  const image = new Image();
  image.alt = "";
  const ordered = [...type.sprites].sort((a,b) => (a.zIndex ?? 999) - (b.zIndex ?? 999));
  image.src = spriteUrl(ordered.at(-1).path);
  return image;
}

function revealPack(rewards) {
  $("reward-cards").replaceChildren(...rewards.map(id => {
    const type = BLOCK_TYPES[id];
    const card = make("div",type?.name ?? id);
    if (type) card.prepend(blockImage(type));
    return card;
  }));
  if (!$("rewards").open) $("rewards").showModal();
}

function renderInventory() {
  const entries = Object.entries(gardenState?.inventory || {}).filter(([id,n]) => BLOCK_TYPES[id] && n > 0);
  const stamp = JSON.stringify([entries, inventoryType]);
  if (stamp !== inventoryStamp) {
    inventoryStamp = stamp;
    $("inventory").replaceChildren(...entries.map(([id,n]) => {
      const type = BLOCK_TYPES[id];
      const b = make("button",type.name + " × " + n);
      b.type = "button";
      b.setAttribute("aria-pressed", String(inventoryType === id));
      b.prepend(blockImage(type));
      b.addEventListener("click", () => {
        inventoryType = id;
        renderControls();
      });
      return b;
    }));
  }
  for (const b of $("inventory").querySelectorAll("button")) b.disabled = !online || busy;
  $("no-inventory").hidden = entries.length > 0;
}

const when = ms => new Intl.DateTimeFormat(undefined,{dateStyle:"medium", timeStyle:"short"}).format(new Date(ms));

function renderPacks() {
  const entries = gardenState?.unclaimedPacks || [];
  const stamp = JSON.stringify(entries);
  if (stamp !== packsStamp) {
    packsStamp = stamp;
    $("packs").replaceChildren(...entries.map(pack => {
      const li = make("li", when(pack.completedAt) + " · " + format(pack.durationMs));
      const b = make("button","Claim pack");
      b.type = "button";
      b.addEventListener("click", () => void gardenAction({action:"claim",sessionId:pack.sessionId}));
      li.append(b);
      return li;
    }));
  }
  for (const b of $("packs").querySelectorAll("button")) b.disabled = !online || busy;
  $("no-packs").hidden = entries.length > 0;
}

function renderHistory() {
  const entries = timerState?.history.slice(0,10) || [];
  const stamp = JSON.stringify(entries);
  if (stamp !== historyStamp) {
    historyStamp = stamp;
    $("history").replaceChildren(...entries.map(s => make("li",when(s.completedAt) + " · " + format(s.durationMs))));
  }
  $("no-history").hidden = entries.length > 0;
}

async function request(path, body) {
  const headers = {Accept:"application/json"};
  if (token) {
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    if (!local && location.protocol !== "https:") throw new Error("Use HTTPS outside localhost.");
    headers.Authorization = "Bearer " + token;
  }
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(api + path,{
    method:body ? "POST" : "GET", headers,
    ...(body ? {body:JSON.stringify(body)} : {}),
    credentials:"same-origin", cache:"no-store", redirect:"error", signal:AbortSignal.timeout(6500),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = typeof data?.error === "string" ? data.error : "Shaanbot connection failed.";
    throw Object.assign(new Error(msg),{status:res.status});
  }
  if (!data || typeof data !== "object") throw new Error("Invalid Shaanbot response.");
  return data;
}

function applyTimer(next) {
  if (!next.timer || !["idle","running","paused"].includes(next.timer.status) ||
      !Number.isFinite(next.serverNow) || !Array.isArray(next.history) ||
      !Number.isInteger(next.timer.version) || !Number.isFinite(next.timer.remainingMs) ||
      (next.timer.status === "running" && !Number.isFinite(next.timer.endsAt))) {
    throw new Error("Unexpected timer response.");
  }
  if (!timerState || next.timer.version >= timerState.timer.version) {
    timerState = next;
    sampledAt = performance.now();
  }
}

function applyGarden(next) {
  if (!next.inventory || !Array.isArray(next.placements) || !Array.isArray(next.unclaimedPacks) ||
      !Number.isInteger(next.version)) throw new Error("Unexpected garden response.");
  if (!gardenState || next.version >= gardenState.version) gardenState = next;
  if (inventoryType && !(gardenState.inventory[inventoryType] > 0)) inventoryType = null;
}

async function refresh() {
  if (busy || refreshing) return;
  refreshing = true;
  const expected = generation;
  try {
    const [timer,garden] = await Promise.all([request("/state"),request("/garden")]);
    if (expected !== generation) return;
    applyTimer(timer); applyGarden(garden); setConnection();
  } catch (err) {
    if (expected === generation) {
      setConnection(err);
      if (!err.status && err.message === "Use HTTPS outside localhost.") feedback(err.message);
    }
  } finally {
    if (expected === generation) refreshing = false;
  }
}

async function mutate(path, body, apply) {
  if (!online || busy) return;
  const expected = ++generation;
  refreshing = false;
  busy = true;
  feedback("");
  renderControls();
  try {
    const result = await request(path,body);
    if (expected !== generation) return;
    apply(result);
    if (Array.isArray(result.lastClaim?.rewards)) {
      const names = result.lastClaim.rewards.map(id => BLOCK_TYPES[id]?.name ?? id);
      if (names.length) {
        feedback("Pack opened: " + names.join(", ") + ".");
        revealPack(result.lastClaim.rewards);
      }
    }
  } catch (err) {
    if (expected !== generation) return;
    feedback(err.status === 409 ? err.message + " Refreshing; your action wasn’t retried." : err.message);
    if (!err.status || err.status === 401 || err.status >= 500) setConnection(err);
  } finally {
    if (expected === generation) {
      busy = false;
      renderControls();
      void refresh();
    }
  }
}
function timerAction(action) {
  if (!timerState) return;
  const body = {action,expectedVersion:timerState.timer.version};
  if (action === "start") {
    if (!$("minutes").reportValidity()) return;
    body.durationMs = $("minutes").valueAsNumber * 60000;
  }
  return mutate("/commands",body,applyTimer);
}
function gardenAction(body) {
  if (!gardenState) return;
  return mutate("/garden/actions",{...body,expectedVersion:gardenState.version},applyGarden);
}
$("toggle").addEventListener("click", () => {
  const status = timerState?.timer.status;
  if (status) void timerAction(status === "running" ? "pause" : status === "paused" ? "resume" : "start");
});
$("cancel").addEventListener("click", () => void timerAction("cancel"));
$("place").addEventListener("click", () => {
  const selected = coordinates();
  if (inventoryType && selected && !tileAt(selected)) void gardenAction({action:"place",type:inventoryType,...selected});
});
$("remove").addEventListener("click", () => {
  const block = tileAt(coordinates());
  if (block) void gardenAction({action:"remove",id:block.id});
});
function changeToken(next) {
  ++generation;
  busy = refreshing = online = false;
  token = next;
  if (token) session?.setItem(storageKey,token);
  else session?.removeItem(storageKey);
  $("token").value = "";
  feedback("");
  clearState();
  void refresh();
}
$("connection-form").addEventListener("submit", event => {
  event.preventDefault();
  changeToken($("token").value.trim());
});
$("forget").addEventListener("click", () => changeToken(""));
document.addEventListener("visibilitychange", () => { if (!document.hidden) void refresh(); });
setInterval(timerTick,250);
setInterval(() => { if (!document.hidden) void refresh(); }, 2500);
void refresh();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
