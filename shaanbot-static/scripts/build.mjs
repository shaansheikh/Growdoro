import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const project = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const upstream = resolve(process.argv[2] || resolve(project, ".."));
const destination = resolve(process.argv[3] || resolve(project, "dist"));
const {BLOCK_TYPES, TILE_CONFIG} = await import(pathToFileURL(resolve(upstream, "app/constants/blocks.ts")).href);
const registry = {};
const paths = new Set();
for (const [id, value] of Object.entries(BLOCK_TYPES)) {
  const { name, category, rarity, sprites, imageScale, yOffset, opacity } = value;
  registry[id] = { name, category, rarity, sprites, imageScale, yOffset, opacity };
  for (const { path } of sprites ?? []) paths.add(path);
}
await mkdir(destination, { recursive: true });
for (const file of ["index.html", "style.css", "app.js", "renderer.js", "icon.svg", "manifest.webmanifest", "sw.js"]) {
  await copyFile(resolve(project, "src", file), resolve(destination, file));
}
await writeFile(resolve(destination, "blocks.js"),
  `// Generated from Growdoro's app/constants/blocks.ts.\nexport const BLOCK_TYPES = ${JSON.stringify(registry, null, 2)};\nexport const TILE_CONFIG = ${JSON.stringify(TILE_CONFIG)};\n`);
for (const path of paths) {
  if (!/^\/sprites\/[a-z-]+\/[a-z-]+\.png$/.test(path)) throw Error("Unexpected sprite path");
  const output = resolve(destination, "." + path);
  await mkdir(dirname(output), {recursive: true});
  await copyFile(resolve(upstream, "public", "." + path), output);
}
console.log(`Built static Growdoro client at ${destination}; ${paths.size} original sprites.`);
