import { BLOCK_TYPES, TILE_CONFIG } from "./blocks.js";

export const spriteUrl = path => new URL("." + path, import.meta.url).href;
export const depthOf = block => block.x + block.y + block.z * 100;

// Extracted from Growdoro's IsometricGarden.tsx: the projected coordinate is
// the diamond's top point, with the same height offset per Z layer.
export function project(x, y, z, camera) {
  return {
    x: (x - y) * (TILE_CONFIG.width * camera.zoom / 2) + camera.x,
    y: (x + y) * (TILE_CONFIG.height * camera.zoom / 2) -
      z * (TILE_CONFIG.depth * camera.zoom) + camera.y,
  };
}

export function pick(x, y, z, camera) {
  const dx = (x - camera.x) / (TILE_CONFIG.width * camera.zoom / 2);
  const dy = (y - camera.y + z * TILE_CONFIG.depth * camera.zoom) /
    (TILE_CONFIG.height * camera.zoom / 2);
  return {x: Math.floor((dx + dy) / 2), y: Math.floor((dy - dx) / 2), z};
}

function diamond(ctx, x, y, width, height) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + width / 2, y + height / 2);
  ctx.lineTo(x, y + height);
  ctx.lineTo(x - width / 2, y + height / 2);
  ctx.closePath();
}

// Original Growdoro sprite aspect-fit, opacity and y-offset calculation.
function drawSprite(ctx, img, screen, camera, scale, offset, opacity) {
  const aspect = img.width / img.height;
  const targetWidth = TILE_CONFIG.width * camera.zoom;
  const targetHeight = (TILE_CONFIG.height + TILE_CONFIG.depth) * camera.zoom;
  const width = Math.min(targetWidth, targetHeight * aspect) * scale;
  const height = width / aspect;
  ctx.globalAlpha = opacity;
  ctx.drawImage(img, screen.x - width / 2, screen.y - height / 2 - offset * camera.zoom,
    width, height);
  ctx.globalAlpha = 1;
}

export class GardenBoard {
  constructor(canvas, select) {
    this.canvas = canvas;
    this.select = select;
    this.zoom = 1;
    this.pan = {x:0,y:0};
    this.images = new Map();
    this.placements = [];
    this.selection = {x:0,y:0,z:0};
    this.ctx = canvas.getContext("2d");
    new ResizeObserver(() => this.render()).observe(canvas);
    for (const block of Object.values(BLOCK_TYPES)) {
      for (const sprite of block.sprites) {
        if (this.images.has(sprite.path)) continue;
        const img = new Image();
        this.images.set(sprite.path, img);
        img.onload = () => this.render();
        img.src = spriteUrl(sprite.path);
      }
    }
    canvas.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      this.drag = {id:event.pointerId,x:event.clientX,y:event.clientY,
        startX:this.pan.x,startY:this.pan.y};
    });
    canvas.addEventListener("pointermove", event => {
      if (this.drag?.id !== event.pointerId) return;
      const dx = event.clientX - this.drag.x, dy = event.clientY - this.drag.y;
      if (!this.drag.moved && Math.hypot(dx, dy) < 5) return;
      this.drag.moved = true;
      this.pan = {x: this.drag.startX + dx, y: this.drag.startY + dy};
      this.render();
    });
    canvas.addEventListener("pointerup", event => {
      if (this.drag?.id !== event.pointerId) return;
      const moved = this.drag.moved;
      this.drag = null;
      if (moved) return;
      const b = canvas.getBoundingClientRect();
      const cell = pick(event.clientX - b.left - canvas.clientLeft,
        event.clientY - b.top - canvas.clientTop, this.selection?.z ?? 0, this.camera());
      if (Math.abs(cell.x) <= 12 && Math.abs(cell.y) <= 12) this.select(cell);
    });
    canvas.addEventListener("pointercancel", () => { this.drag = null; });
  }

  camera() {
    return {x:this.canvas.clientWidth/2 + this.pan.x, y:this.canvas.clientHeight*.53 + this.pan.y,
      zoom:this.zoom};
  }

  set(placements, selection) {
    this.placements = placements;
    this.selection = selection;
    this.render();
  }

  scale(multiplier) {
    this.zoom = Math.min(2.3, Math.max(.32, this.zoom * multiplier));
    this.render();
  }

  center() {
    this.zoom = 1;
    this.pan = {x:0,y:0};
    this.render();
  }

  render() {
    if (!this.ctx) return;
    const {canvas,ctx} = this;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,w,h);
    const camera = this.camera();
    const tw = TILE_CONFIG.width * camera.zoom, th = TILE_CONFIG.height * camera.zoom;
    ctx.strokeStyle = "#4b9ca92b";
    ctx.lineWidth = 1;
    for (let x = -12; x <= 12; x++) for (let y = -12; y <= 12; y++) {
      const p = project(x,y,0,camera);
      if (p.x < -tw || p.x > w+tw || p.y < -th || p.y > h+th) continue;
      diamond(ctx,p.x,p.y,tw,th);
      ctx.stroke();
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    for (const block of [...this.placements].sort((a,b) => depthOf(a) - depthOf(b))) {
      const type = BLOCK_TYPES[block.type];
      if (!type) continue;
      const p = project(block.x,block.y,block.z,camera);
      const sprites = type.sprites.map((sprite,index) => ({sprite,index})).sort(
        (a,b) => (a.sprite.zIndex ?? a.index) - (b.sprite.zIndex ?? b.index));
      for (const {sprite} of sprites) {
        const img = this.images.get(sprite.path);
        if (!img?.naturalWidth) continue;
        drawSprite(ctx,img,p,camera,sprite.scale ?? type.imageScale ?? TILE_CONFIG.defaultImageScale,
          sprite.yOffset ?? type.yOffset ?? 0, sprite.opacity ?? type.opacity ?? 1);
      }
    }
    if (this.selection) {
      const {x,y,z} = this.selection;
      const p = project(x,y,z,camera);
      diamond(ctx,p.x,p.y,tw,th);
      ctx.fillStyle = "#fff7bd60";
      ctx.strokeStyle = "#245841";
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
    }
  }
}
