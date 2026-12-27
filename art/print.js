import { createCanvas, Path2D } from '@napi-rs/canvas';
import { writeFile } from 'node:fs/promises';

// One stencil per ink. Unprinted areas reveal the page underneath.
const W = 600,
  H = 560,
  scale = 2;
const width = W * scale,
  height = H * scale;
const inks = [
  [16, 50, 169],
  [255, 62, 27],
  [255, 184, 0],
];
const [blue, red, yellow] = [0, 1, 2];
const plates = inks.map(() => {
  const ctx = createCanvas(width, height).getContext('2d');
  ctx.scale(scale, scale);
  ctx.lineJoin = ctx.lineCap = 'round';
  return ctx;
});
let seed = 43109;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 0x100000000;
}
function fill(ink, d, density = 1) {
  const ctx = plates[ink];
  ctx.globalAlpha = density;
  ctx.fill(new Path2D(d));
  ctx.globalAlpha = 1;
}
function stroke(ink, d, width) {
  const ctx = plates[ink];
  ctx.lineWidth = width;
  ctx.stroke(new Path2D(d));
}
function clear(d) {
  const path = new Path2D(d);
  for (const ctx of plates) {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fill(path);
    ctx.globalCompositeOperation = 'source-over';
  }
}
function shape(ink, d) {
  clear(d);
  fill(ink, d);
}
function dot(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
function screen(ink, d, [left, top, right, bottom], pitch, radius) {
  const ctx = plates[ink];
  ctx.save();
  ctx.clip(new Path2D(d));
  for (let y = top, row = 0; y < bottom; y += pitch * 0.87, row++) {
    for (let x = left + ((row % 2) * pitch) / 2; x < right; x += pitch) {
      const r = radius(x, y) * (0.86 + random() * 0.24);
      if (r > 0.12) dot(ctx, x + random() * 0.5, y + random() * 0.5, r);
    }
  }
  ctx.restore();
}
function local(x, y, angle, size, draw) {
  for (const ctx of plates) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(size, size);
  }
  draw();
  for (const ctx of plates) ctx.restore();
}
const tau = Math.PI * 2;
function oval(ink, x, y, rx, ry = rx, angle = 0) {
  local(x, y, angle, 1, () => {
    const d = `M${-rx} 0a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0`;
    if (ink === null) clear(d);
    else shape(ink, d);
  });
}
function sparkle(x, y, size, ink) {
  local(x, y, 0.12, size, () => shape(ink, 'M-17 0Q-2 -2 0 -23Q3 -3 17 0Q3 2 0 22Q-4 2 -17 0'));
}
function petals(x, y, size, color, center, count = 8) {
  local(x, y, random(), size, () => {
    for (let j = 0; j < count; j++) {
      local(0, 0, (tau * j) / count, 1, () =>
        oval(color, 0, -29, 12 + random() * 4, 19 + random() * 6, 0.07),
      );
    }
    oval(center, 0, 0, 17, 16);
    for (let j = 0; j < 17; j++) {
      const a = j * 2.4,
        r = Math.sqrt(j) * 3.5;
      dot(plates[blue], Math.cos(a) * r, Math.sin(a) * r, 1.4);
    }
  });
}
function leaf(x, y, angle, size, ink) {
  local(x, y, angle, size, () => {
    shape(ink, 'M0 0C-40 -16 -36 -63 4 -106C6 -72 48 -40 0 0');
    clear('M0 -3Q-10 -47 1 -78Q-4 -50 3 -12Z');
    for (let j = 0; j < 3; j++) {
      clear(`M-5 ${-20 - j * 15}l-14 -19l14 14Z`);
    }
  });
}
function frond(x, y, angle, size, ink) {
  local(x, y, angle, size, () => {
    stroke(ink, 'M0 0Q-21 -86 6 -183', 5);
    for (let j = 0; j < 4; j++) {
      const root = -6 - 36 * j;
      leaf(-7, root, -1.15 + j * 0.11, 0.74 - j * 0.08, ink);
      leaf(-7, root - 8, 1.08 - j * 0.1, 0.72 - j * 0.075, ink);
    }
    leaf(0, -150, 0.27, 0.52, ink);
  });
}
function sun(x, y, radius) {
  local(x, y, 0, radius / 150, () => {
    const disc =
      'M-150 0C-151 -81 -86 -149 1 -150C86 -151 151 -87 150 0C149 88 88 148 0 150C-80 153 -149 88 -150 0';
    fill(yellow, disc);
    screen(red, disc, [-151, -151, 151, 151], 5, (x, y) => 0.55 + (y + x * 0.45) * 0.014);
  });
}
function note(x, y, tilt, size, ink) {
  local(x, y, tilt, size, () => {
    shape(ink, 'M-2 0L-3 -47L26 -43Q30 -32 23 -24Q16 -35 4 -34L5 0Z');
    oval(ink, -9, 0, 14, 9, -0.41);
  });
}

function singer() {
  sun(245, 226, 179);
  note(86, 128, -0.38, 1.04, blue);
  note(497, 100, 0.24, 0.78, red);
  sparkle(135, 66, 0.63, red);
  sparkle(453, 144, 0.84, blue);
  sparkle(51, 290, 0.7, red);
  sparkle(531, 202, 0.69, yellow);
  frond(142, 476, -0.52, 1.25, blue);
  frond(415, 507, 0.88, 1.01, red);
  leaf(501, 477, 0.9, 0.88, blue);
  // Tail and the three tipped feathers of the crest.
  shape(
    blue,
    'M258 325Q156 374 32 376Q60 403 136 401Q92 416 26 425Q65 451 151 434Q129 456 58 479Q174 491 251 406Z',
  );
  clear('M55 385L196 377L101 389ZM58 429L191 405L136 422ZM104 468L195 428L164 450Z');
  for (let i = 0; i < 3; i++) {
    local(304, 117, -1.03 + i * 0.44, 1 - i * 0.08, () => {
      shape(red, 'M0 0C-9 -31 -37 -86 -8 -89C16 -90 9 -44 0 0');
      clear('M-3 -63L0 -20L-6 -48Z');
    });
  }
  stroke(red, 'M277 408L266 461l-24 14m24 -14 8 17m47 -66 12 47 28 9m-28 -9 -7 15', 8);
  const body =
    'M117 385C187 340 192 300 206 192C214 117 269 82 331 104C390 125 398 177 371 234C345 286 423 364 344 421Q254 482 117 385';
  shape(blue, body);
  const bib =
    'M370 226Q367 250 358 266C344 290 411 368 327 416C296 435 262 434 229 425Q300 387 290 310Q287 243 370 226';
  shape(red, bib);
  screen(blue, bib, [229, 224, 390, 438], 5.6, (x, y) => Math.max(0.2, (y - 300) * 0.019));
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      local(314 + i * 18 - j * 4, 275 + j * 26 + i * 4, 0.34, 0.92, () => clear('M0 0Q3 9 11 -1Q9 18 0 0'));
    }
  // Open bill, crescent eye, and cheek.
  shape(red, 'M372 172Q407 143 435 151Q405 186 374 195Z');
  shape(yellow, 'M374 201L422 215Q390 232 364 219Z');
  clear('M313 167Q331 134 353 162Q333 151 313 171Z');
  oval(yellow, 334, 194, 21, 13, -0.16);
  for (const d of ['M431 186l30 -9', 'M433 198l39 4', 'M426 208l22 15']) stroke(red, d, 5);
  const wing =
    'M275 270C255 213 199 225 156 206Q97 179 65 151Q60 193 119 237Q77 220 49 197Q51 245 119 277Q80 270 60 256Q65 291 150 317Q113 321 101 315Q119 347 203 344Q281 342 275 270Z';
  shape(blue, wing);
  screen(red, wing, [40, 150, 275, 344], 5.5, (x, y) => 1.7 - (x - 50) * 0.009);
  for (const d of [
    'M88 183Q135 227 205 251Q131 235 88 183',
    'M73 228Q129 271 192 277Q115 279 73 228',
    'M90 278Q151 304 197 299Q157 315 90 278',
    'M136 328Q175 332 221 315Q188 338 136 328',
  ])
    clear(d);
  for (let i = 0; i < 10; i++)
    oval(i % 3 === 0 ? yellow : null, 207 + random() * 45, 257 + random() * 60, 5, 2.2, 0.35);
  // Cushioned headphones with a shell, swivel joint and flex.
  stroke(blue, 'M186 190C176 56 338 21 388 144', 29);
  stroke(yellow, 'M180 183C173 65 326 12 384 134', 15);
  stroke(red, 'M216 213C144 347 341 319 223 451Q177 508 319 504C378 504 459 501 488 454', 7);
  local(225, 187, 0.18, 1, () => {
    oval(null, 5, 0, 59, 72);
    oval(blue, 7, 0, 57, 66);
    oval(red, -3, 2, 52, 62);
    oval(yellow, -10, 0, 42, 51);
    oval(blue, -11, 0, 29, 37);
    for (let j = -2; j < 3; j++)
      stroke(yellow, `M${j * 8 - 11} ${-22 + Math.abs(j) * 7}v${44 - Math.abs(j) * 14}`, 4.4);
    shape(red, 'M-39 -39L-47 -91Q-37 -107 -24 -95L-12 -48Q-24 -32 -39 -39');
    oval(yellow, -29, -53, 6);
  });
  // Ribbon microphone, turned toward the bird.
  local(490, 313, -0.24, 1, () => {
    stroke(blue, 'M-57 -3V21C-57 95 57 93 57 21V-3M0 76L-21 146', 13);
    shape(blue, 'M-69 150Q-32 118 36 161L37 173H-75Z');
    const grill = 'M-43 -30C-43 -102 44 -99 43 -30L42 16C45 84 -43 84 -43 17Z';
    shape(blue, grill);
    screen(red, grill, [-45, -84, 46, 70], 4.8, (x, y) => 0.68 + x * 0.018 + y * 0.006);
    for (let i = 0; i < 7; i++) {
      const w = 35 - Math.pow(i - 3, 2) * 1.4;
      clear(`M${-w} ${-54 + i * 14}q${w} -5 ${2 * w} 0v6q${-w} -4 ${-2 * w} 0Z`);
    }
    oval(red, -55, 4, 10);
    oval(red, 55, 4, 10);
  });
  frond(295, 531, -1.26, 0.87, blue);
  leaf(211, 506, -0.3, 0.7, blue);
  leaf(325, 530, 1.35, 1, red);
  leaf(108, 509, -0.91, 0.65, yellow);
  leaf(448, 508, 1.28, 0.95, blue);
  petals(152, 458, 1.04, red, yellow, 9);
  petals(356, 470, 0.74, yellow, red, 7);
  petals(471, 474, 1.1, red, yellow);
  sparkle(395, 390, 0.55, blue);
  sparkle(71, 501, 0.76, red);
}

function writer() {
  sun(359, 234, 164);
  frond(469, 385, 0.4, 1.18, blue);
  frond(113, 419, -0.32, 1.04, red);
  sparkle(52, 186, 0.74, yellow);
  sparkle(525, 106, 1, red);
  sparkle(295, 49, 0.63, blue);
  sparkle(471, 53, 0.42, blue);
  local(284, 308, 0.072, 1, () => {
    // Return arm, platen and feeds.
    stroke(blue, 'M-167 -41L-174 -99L-253 -110', 9);
    stroke(blue, 'M-213 -50H218', 16);
    shape(blue, 'M-206 -66H188V-6H-206Z');
    for (const x of [-234, 210]) shape(blue, `M${x} -76h22v53h-22Z`);
    const sheet = 'M-134 -43Q-120 -126 -176 -218L103 -235Q148 -153 136 -45Z';
    shape(blue, sheet);
    const paper = 'M-130 -41Q-117 -130 -169 -214L100 -230Q143 -149 131 -41Z';
    clear(paper);
    fill(yellow, paper, 0.13);
    screen(red, paper, [-165, -229, 139, -40], 4.4, (x, y) => 0.55 + (x - 80) * 0.012);
    for (const x of [-106, -75]) {
      shape(red, `M${x} -147q-11 -26 13 -38l5 6q-13 6 -11 15l9 -1 2 17Z`);
    }
    for (const [i, w] of [176, 142, 184, 107].entries()) {
      for (let j = 0; j < w; j += 9)
        stroke(blue, `M${-102 + j} ${-127 + 18 * i - j * 0.05 + random() * 2}l${4 + random() * 2} -.25`, 5);
    }
    stroke(blue, 'M-154 -61L160 -66', 6);
    for (const x of [-96, 87]) shape(blue, `M${x} -79h14v30h-14Z`);
    const caseTop =
      'M-192 -56Q-181 -61 -142 -56L-93 -55Q-75 -15 -22 -13Q59 -6 88 -58L168 -60Q193 -61 197 -43L211 45L-205 52Z';
    shape(red, caseTop);
    screen(blue, caseTop, [-205, -61, 212, 53], 4.8, (x, y) => 0.5 + y * 0.028 + x * 0.001);
    for (let j = -10; j <= 10; j++) stroke(yellow, `M${j * 3.2 - 4} -19L${j * 7} -47`, 3.7);
    shape(blue, 'M-22 -60H13L6 -28H-17Z');
    shape(yellow, 'M-13 -54H4L1 -43H-11Z');
    for (let i = 0; i < 4; i++) {
      clear(`M-171 ${-28 + 9 * i}h58v3h-58Z`);
    }
    oval(yellow, 141, -14, 23, 21);
    for (let j = -2; j < 3; j++)
      stroke(blue, `M${141 + j * 6} ${-25 + Math.abs(j) * 4}v${22 - Math.abs(j) * 8}`, 3.5);
    // Angled deck with individual keycaps, two feet, and a space bar.
    shape(blue, 'M-192 137L-147 142L-145 175H-189ZM130 136H179V174H132Z');
    shape(blue, 'M-202 38H204L225 116V146Q225 154 206 156L-221 161Q-234 160 -233 137V116Z');
    shape(red, 'M-204 19Q0 34 207 18L225 120Q222 147 202 146L-207 149Q-237 150 -230 124Z');
    shape(blue, 'M-180 40L184 36L194 110L-198 118Z');
    for (let row = 0; row < 3; row++) {
      const n = 12 - row;
      for (let j = 0; j < n; j++) {
        const x = (j - (n - 1) / 2) * 30,
          y = 52 + 24 * row - x * 0.012;
        oval(row === 1 && j === 0 ? yellow : null, x, y, 12, 8.3, -0.04);
        stroke(blue, `M${x - 3} ${y}l5 -.5`, 2.4);
      }
    }
    shape(blue, 'M-99 120L97 117L99 132L-102 136Z');
    clear('M-96 120L95 117L95 125L-98 129Z');
  });
  // A tiny second voice perched on the platen.
  local(447, 191, 0.09, 1, () => {
    stroke(blue, 'M-27 28v27l-16 3m52-27v26l-16 1', 5);
    shape(blue, 'M-63 -21Q-98 -19 -107 -9L-61 1Z');
    shape(
      yellow,
      'M-71 -16C-84 -66 -16 -84 9 -40Q24 -10 84 -31Q71 -8 49 2L81 -4Q61 28 35 27Q-36 82 -71 -16Z',
    );
    oval(blue, -46, -34, 7);
    oval(red, -32, -17, 11, 7);
    shape(red, 'M-15 2Q-11 -9 9 -4Q38 3 58 -10Q32 40 -3 23Q-16 17 -15 2');
    clear('M0 7L39 4Q24 12 0 7ZM-1 13L28 16Q17 21 -1 13Z');
    stroke(blue, 'M-48 -61l-15 -20M-40 -61l-4 -24', 4);
  });
  frond(444, 518, 0.95, 0.94, blue);
  leaf(461, 502, 0.27, 0.86, red);
  leaf(210, 514, -1.45, 1.3, blue);
  leaf(107, 470, -0.82, 0.96, blue);
  leaf(105, 471, -1.6, 0.7, yellow);
  petals(110, 442, 1.12, red, yellow, 8);
  petals(446, 469, 1.04, yellow, red, 9);
  petals(368, 496, 0.68, blue, yellow, 6);
  sparkle(251, 507, 0.69, red);
  sparkle(552, 385, 0.78, yellow);
}

async function print(name, draw) {
  for (const plate of plates) plate.clearRect(0, 0, W, H);
  draw();

  // Feed each plate through a slightly different offset. Porous ink and stock fibers
  // vary coverage inside the marks; multiply overlaps and leave bare stock transparent.
  const offsets = [
    [0, 0],
    [3, 2],
    [-2, 1],
  ];
  const masks = plates.map((ctx) => ctx.getImageData(0, 0, width, height).data);
  const out = createCanvas(width, height);
  const ctx = out.getContext('2d');
  const image = ctx.createImageData(width, height);
  const px = image.data;
  const coverage = [0, 0, 0];
  for (let y = 4; y < height - 4; y++) {
    for (let x = 4; x < width - 4; x++) {
      const odd = random() - 0.5;
      for (let i = 0; i < 3; i++) {
        const [dx, dy] = offsets[i];
        const sx = x + dx + Math.round(odd * 2.7);
        const sy = y + dy + Math.round((random() - 0.5) * 2.9);
        const stencil = masks[i][(sy * width + sx) * 4 + 3] / 255;
        const ink = random();
        const fiber = 0.018 * Math.sin(x * 0.071 + y * 0.029 + i) + 0.016 * Math.sin(y * 0.13 - x * 0.02);
        coverage[i] = stencil * (ink < 0.06 ? 0.28 + ink * 4 : Math.min(1, 0.85 + ink * 0.17 + fiber));
      }
      const alpha = 1 - coverage.reduce((rest, c) => rest * (1 - c), 1);
      if (!alpha) continue;
      const j = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const reflected = inks.reduce(
          (light, ink, i) => light * (1 - coverage[i] * (1 - ink[channel] / 255)),
          1,
        );
        px[j + channel] = (255 * (reflected - (1 - alpha))) / alpha;
      }
      px[j + 3] = 255 * alpha;
    }
  }
  ctx.putImageData(image, 0, 0);
  await writeFile(new URL(`../public/assets/${name}.webp`, import.meta.url), await out.encode('webp', 88));
}

await print('penyanyi-pagi', singer);
await print('mesin-tik', writer);

// Tile of uncoated stock shared by the page and the controls.
const stock = createCanvas(360, 360);
const paper = stock.getContext('2d');
const grain = paper.createImageData(360, 360);
for (let j = 0; j < grain.data.length; j += 4) {
  const shade = 255 - random() ** 2 * 48 - (random() < 0.009 ? 76 : 0);
  grain.data[j] = grain.data[j + 1] = grain.data[j + 2] = shade;
  grain.data[j + 3] = 255;
}
paper.putImageData(grain, 0, 0);
await writeFile(new URL('../public/assets/serat.webp', import.meta.url), await stock.encode('webp', 88));
