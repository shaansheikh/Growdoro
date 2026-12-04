import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
import {pathToFileURL} from "node:url";

const root = resolve(process.argv[2] ?? "dist");
const browserModule = process.env.PLAYWRIGHT_MODULE;
const chromiumBinary = process.env.CHROMIUM_BINARY;
if (!browserModule || !chromiumBinary) throw Error("Set PLAYWRIGHT_MODULE and CHROMIUM_BINARY for the browser smoke test.");
const {chromium} = await import(pathToFileURL(browserModule));
const token = "fixture-owner";
const now = Date.now();
const history = [];
let timer = {status:"idle",phase:"focus",sessionId:null,version:0,endsAt:null,remainingMs:0};
let garden = {inventory:{},placements:[],unclaimedPacks:[],version:0};
const sent = [];
const mime = {".html":"text/html",".js":"text/javascript",".css":"text/css",".webmanifest":"application/manifest+json",".svg":"image/svg+xml",".png":"image/png"};
const reply = (res,data,status=200) => {
  res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"});
  res.end(JSON.stringify(data));
};
const server = createServer(async (req,res) => {
  const path = new URL(req.url,"http://localhost").pathname;
  try {
    if (path.startsWith("/garden/")) {
      const name = resolve(root,path.slice("/garden/".length) || "index.html");
      if (!name.startsWith(root+sep)) return reply(res,{error:"Not found"},404);
      const bytes = await readFile(name);
      res.writeHead(200,{"Content-Type":mime[extname(name)] || "application/octet-stream"});
      return res.end(bytes);
    }
    if (req.headers.authorization !== "Bearer "+token) return reply(res,{error:"Authorization required"},401);
    if (req.method === "GET") {
      if (path.endsWith("/state")) return reply(res,{timer,history,serverNow:Date.now()});
      if (path.endsWith("/garden")) return reply(res,garden);
      return reply(res,{error:"Not found"},404);
    }
    let raw = "";
    for await (const bytes of req) raw += bytes;
    const body = JSON.parse(raw);
    sent.push([path,body]);
    if (path.endsWith("/commands")) {
      if (body.expectedVersion !== timer.version) return reply(res,{error:"Timer changed"},409);
      if (body.action === "start") {
        timer = {...timer,status:"running",sessionId:"fixture-session",endsAt:Date.now()+body.durationMs,
          remainingMs:body.durationMs,version:timer.version+1};
      } else if (body.action === "pause") {
        timer = {...timer,status:"paused",endsAt:null,remainingMs:timer.endsAt-Date.now(),version:timer.version+1};
      } else if (body.action === "resume") {
        timer = {...timer,status:"running",endsAt:Date.now()+timer.remainingMs,version:timer.version+1};
      }
      return reply(res,{timer,history,serverNow:Date.now()});
    }
    if (path.endsWith("/garden/actions")) {
      if (body.expectedVersion !== garden.version) return reply(res,{error:"Garden changed"},409);
      if (body.action === "claim") {
        garden = {...garden,inventory:{daisy:2,dirt:1},unclaimedPacks:[],version:garden.version+1};
        return reply(res,{...garden,lastClaim:{sessionId:body.sessionId,rewards:["daisy","daisy","dirt"]}});
      }
      if (body.action === "place") {
        garden = {...garden,inventory:{...garden.inventory,daisy:1},placements:[{id:"tile",type:body.type,x:body.x,y:body.y,z:body.z}],version:garden.version+1};
      } else if (body.action === "remove") {
        garden = {...garden,inventory:{...garden.inventory,daisy:2},placements:[],version:garden.version+1};
      }
      return reply(res,garden);
    }
    return reply(res,{error:"Not found"},404);
  } catch (error) {return reply(res,{error:error.message},500);}
});
await new Promise(ok => server.listen(0,"127.0.0.1",ok));
const base = "http://127.0.0.1:"+server.address().port;
let browser;
try {
  browser = await chromium.launch({executablePath:chromiumBinary,args:["--no-sandbox","--disable-dev-shm-usage"]});
  const context = await browser.newContext({viewport:{width:390,height:844}});
  await context.addInitScript(() => {
    window.drawnSprites = [];
    const { drawImage } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
      if (image instanceof HTMLImageElement) window.drawnSprites.push(image.currentSrc);
      return drawImage.call(this, image, ...args);
    };
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror",error => errors.push(error.message));
  const requests = [];
  page.on("request", request => requests.push(request.url()));
  await page.goto(base+"/garden/");
  await page.getByText(/Token required/).waitFor();
  assert(await page.getByRole("button",{name:"Start",exact:true}).isDisabled());
  await page.getByLabel("Access token").fill(token);
  await page.getByRole("button",{name:"Connect",exact:true}).click();
  await page.getByText("Synced with Shaanbot").waitFor();
  await page.locator("#minutes").fill("2");
  await page.getByRole("button",{name:"Start",exact:true}).click();
  await page.getByRole("button",{name:"Pause",exact:true}).waitFor();
  assert.deepEqual(sent.at(-1),["/api/pomodoro/commands",{action:"start",durationMs:120000,expectedVersion:0}]);
  // Simulate a command from a second device while this page is open.
  timer = {...timer,status:"paused",endsAt:null,remainingMs:56000,version:2};
  await page.getByRole("button",{name:"Resume",exact:true}).waitFor();
  await page.getByRole("button",{name:"Resume",exact:true}).click();
  await page.getByRole("button",{name:"Pause",exact:true}).waitFor();
  assert.deepEqual(sent.at(-1),["/api/pomodoro/commands",{action:"resume",expectedVersion:2}]);
  const row = {sessionId:"fixture-session",startedAt:now-60000,completedAt:now,durationMs:60000};
  timer = {...timer,status:"idle",sessionId:null,endsAt:null,remainingMs:0,version:4};
  history.push(row);
  garden = {...garden,unclaimedPacks:[row]};
  await page.getByRole("button",{name:"Claim pack",exact:true}).click();
  await page.getByRole("dialog",{name:"You opened a pack"}).waitFor();
  await page.getByRole("button",{name:"Back to garden"}).click();
  await page.getByText("Pack opened: Daisy, Daisy, Grass.").waitFor();
  assert.deepEqual(sent.at(-1),["/api/pomodoro/garden/actions",{action:"claim",sessionId:"fixture-session",expectedVersion:0}]);
  await page.getByRole("button",{name:"Daisy × 2",exact:true}).click();
  await page.locator("#x").fill("1");
  await page.locator("#y").fill("-1");
  await page.getByRole("button",{name:"Place selected block",exact:true}).click();
  await page.getByRole("button",{name:"Daisy × 1",exact:true}).waitFor();
  assert.deepEqual(sent.at(-1),["/api/pomodoro/garden/actions",{action:"place",type:"daisy",x:1,y:-1,z:0,expectedVersion:1}]);
  await page.waitForFunction(() => window.drawnSprites.some(url => url.endsWith("/sprites/plants/daisy.png")));
  // Simulate an outside placement change: refresh and never retry the removal.
  garden = {...garden,version:3};
  const beforeConflict = sent.length;
  await page.getByRole("button",{name:"Remove block",exact:true}).click();
  await page.getByText(/your action wasn’t retried/).waitFor();
  assert.equal(sent.length,beforeConflict+1);
  await page.getByRole("button",{name:"Remove block",exact:true}).click();
  await page.getByRole("button",{name:"Daisy × 2",exact:true}).waitFor();
  await page.reload();
  await page.getByText("Synced with Shaanbot").waitFor();
  const other = await context.newPage();
  await other.goto(base+"/garden/");
  await other.getByText(/Token required/).waitFor();
  assert(requests.some(url => url.endsWith("/garden/sprites/plants/daisy.png")));
  assert(requests.every(url => url.startsWith(base+"/")));
  assert.deepEqual(errors,[]);
  await page.evaluate(() => navigator.serviceWorker.ready);
  console.log("PASS: mobile-sized Chromium, authenticated controls, remote pause/resume, claim/place/remove, 409 recovery, original canvas sprite, tab-only token and service worker.");
} finally {
  if (browser) await browser.close();
  await new Promise(ok => server.close(ok));
}
