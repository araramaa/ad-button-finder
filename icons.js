// ×の記号を「形」から探す
// （矢印は、広告の先へ進んでしまうことがあるので探さない）
// 流れ：同じ色のかたまりを集める → 見本の形と比べる → 位置や背景で点数を付ける

const SHAPE_SIZE = 32;   // 形を比べるときのマス目の数
const MIN_MATCH = 0.6;   // 見本とこれ以上重なれば、その形とみなす
// 見落としを減らすため、自信の低いものも「念のため」の候補（weak）として残す
const WEAK_MATCH = 0.55; // これ以上似ていれば「念のため」には入れる
const MIN_SCORE = 55;    // これ以上の点数なら有力な候補
const WEAK_SCORE = 30;   // これより低い点数は出さない
const MAX_ICONS = 8;     // 有力な候補はこの数まで
const MAX_WEAK = 6;      // 「念のため」の候補はこの数まで

// かたまりを 32×32 のマス目に直す（縦横の比率は保つ）
function toGrid(pixels, width, box) {
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const size = Math.max(w, h);
  const inside = new Uint8Array(w * h);
  for (const at of pixels) {
    const x = (at % width) - box.x0;
    const y = Math.floor(at / width) - box.y0;
    inside[y * w + x] = 1;
  }
  const grid = new Float32Array(SHAPE_SIZE * SHAPE_SIZE);
  const samples = 3;
  const step = size / SHAPE_SIZE / samples;
  for (let gy = 0; gy < SHAPE_SIZE * samples; gy++) {
    for (let gx = 0; gx < SHAPE_SIZE * samples; gx++) {
      const x = Math.floor((gx + 0.5) * step - (size - w) / 2);
      const y = Math.floor((gy + 0.5) * step - (size - h) / 2);
      if (x < 0 || y < 0 || x >= w || y >= h || !inside[y * w + x]) continue;
      grid[Math.floor(gy / samples) * SHAPE_SIZE + Math.floor(gx / samples)] += 1 / (samples * samples);
    }
  }
  return grid;
}

// 2つの形がどれだけ重なるか（0〜1）
function similarity(a, b) {
  let both = 0;
  let either = 0;
  for (let i = 0; i < a.length; i++) {
    both += Math.min(a[i], b[i]);
    either += Math.max(a[i], b[i]);
  }
  return either ? both / either : 0;
}

// 見本の形を作る
function makeTemplates() {
  const list = [];
  const add = (type, name, draw) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.lineJoin = 'miter';
    draw(g);
    const data = g.getImageData(0, 0, 128, 128).data;
    const pixels = [];
    const box = { x0: 128, y0: 128, x1: 0, y1: 0 };
    for (let at = 0; at < 128 * 128; at++) {
      if (data[at * 4 + 3] < 128) continue;
      pixels.push(at);
      const x = at % 128;
      const y = Math.floor(at / 128);
      box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x + 1);
      box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y + 1);
    }
    list.push({
      type,
      name,
      aspect: (box.x1 - box.x0) / (box.y1 - box.y0),
      grid: toGrid(pixels, 128, box),
    });
  };
  const path = (g, points) => {
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  };

  // 線の太さと端の形を変えて、何通りか用意する
  for (const thickness of [8, 13, 19, 27]) {
    for (const cap of ['butt', 'round']) {
      const line = (g, points) => {
        g.lineWidth = thickness;
        g.lineCap = cap;
        path(g, points);
        g.stroke();
      };
      add('close', '×', (g) => { line(g, [[20, 20], [108, 108]]); line(g, [[108, 20], [20, 108]]); });
    }
  }
  return list;
}

// 同じ色でつながった「かたまり」を集める
function findRegions(data, width, height, maxSize) {
  const total = width * height;
  const difference = (a, b) => Math.abs(data[a * 4] - data[b * 4])
    + Math.abs(data[a * 4 + 1] - data[b * 4 + 1])
    + Math.abs(data[a * 4 + 2] - data[b * 4 + 2]);
  const seen = new Uint8Array(total);
  const regions = [];

  // ふちのぼやけた点から始めると形が崩れるので、1回目は色が平らな点から始める
  const isFlat = (at) => (at % width === 0 || difference(at, at - 1) < 24)
    && (at % width === width - 1 || difference(at, at + 1) < 24)
    && (at < width || difference(at, at - width) < 24)
    && (at >= total - width || difference(at, at + width) < 24);

  for (const flatOnly of [true, false]) {
    for (let start = 0; start < total; start++) {
      if (seen[start] || (flatOnly && !isFlat(start))) continue;
      seen[start] = 1;
      const stack = [start];
      let pixels = [];
      const box = { x0: width, y0: height, x1: 0, y1: 0 };
      while (stack.length) {
        const at = stack.pop();
        const x = at % width;
        const y = (at - x) / width;
        box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x + 1);
        box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y + 1);
        // 大きすぎるかたまり（背景など）は、点の記録をやめる
        if (pixels && (box.x1 - box.x0 > maxSize || box.y1 - box.y0 > maxSize)) pixels = null;
        if (pixels) pixels.push(at);
        for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
          if (next < 0 || next >= total || seen[next] || difference(next, start) > 60) continue;
          seen[next] = 1;
          stack.push(next);
        }
      }
      if (pixels && box.x1 - box.x0 >= 6 && box.y1 - box.y0 >= 10) regions.push({ box, pixels });
    }
  }
  return regions;
}

// 「周りより明るい所」「周りより暗い所」を抜き出して、かたまりにする
// 模様の上の半透明の×は、場所で色が変わるので、この方法で補う
function findContrastRegions(data, width, height, maxSize) {
  const gray = new Float32Array(width * height);
  const sums = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      gray[y * width + x] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      row += gray[y * width + x];
      sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1] + row;
    }
  }
  const radius = Math.round(width * 0.03);
  const difference = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius) * (width + 1);
    const y1 = Math.min(height, y + radius + 1) * (width + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const count = (x1 - x0) * ((y1 - y0) / (width + 1));
      const mean = (sums[y1 + x1] - sums[y0 + x1] - sums[y1 + x0] + sums[y0 + x0]) / count;
      difference[y * width + x] = gray[y * width + x] - mean;
    }
  }

  // 明るい側・暗い側と、基準の強さを変えて4回調べる
  return [30, -30, 55, -55].map((level) => {
    const on = (at) => (level > 0 ? difference[at] > level : difference[at] < level);
    const seen = new Uint8Array(width * height);
    const regions = [];
    for (let start = 0; start < width * height; start++) {
      if (seen[start] || !on(start)) continue;
      seen[start] = 1;
      const stack = [start];
      let pixels = [];
      const box = { x0: width, y0: height, x1: 0, y1: 0 };
      while (stack.length) {
        const at = stack.pop();
        const x = at % width;
        const y = (at - x) / width;
        box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x + 1);
        box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y + 1);
        if (pixels && (box.x1 - box.x0 > maxSize || box.y1 - box.y0 > maxSize)) pixels = null;
        if (pixels) pixels.push(at);
        // 斜めの細い線が切れないように、8方向につなげる
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
            const next = at + dy * width + dx;
            if (seen[next] || !on(next)) continue;
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
      if (pixels && box.x1 - box.x0 >= 6 && box.y1 - box.y0 >= 10) regions.push({ box, pixels });
    }
    return regions;
  });
}

const boxWidth = (b) => b.x1 - b.x0;
const boxHeight = (b) => b.y1 - b.y0;
const centerX = (b) => (b.x0 + b.x1) / 2;
const centerY = (b) => (b.y0 + b.y1) / 2;

// 横に同じくらいの大きさのものが並んでいれば、文章の中の1文字とみなす
function isInText(icon, regions, width) {
  const a = icon.box;
  // 画面の中ほどは文章が多いので、少し離れた文字も「となり」とみなす
  const x = centerX(a) / width;
  const reach = x > 0.2 && x < 0.8 ? 1.1 : 0.6;
  return regions.some((region) => {
    const b = region.box;
    if (region === icon.region) return false;
    const ratio = boxHeight(b) / boxHeight(a);
    const gap = Math.max(b.x0 - a.x1, a.x0 - b.x1);
    return ratio > 0.6 && ratio < 1.7
      && boxWidth(b) < boxHeight(a) * 2
      && Math.abs(centerY(a) - centerY(b)) < boxHeight(a) * 0.4
      && gap >= 0 && gap < boxHeight(a) * reach;
  });
}

// 四角いブロックが角だけで接した模様（市松模様）は、×に似て見える。
// ふちを少し削ると本物の×は1つにつながったままだが、模様はバラバラになる
function isBroken(region, width) {
  const size = Math.max(boxWidth(region.box), boxHeight(region.box));
  const depth = Math.max(1, Math.round(size * 0.05));
  let kept = new Set(region.pixels);
  for (let i = 0; i < depth; i++) {
    const next = new Set();
    for (const at of kept) {
      if (kept.has(at - 1) && kept.has(at + 1) && kept.has(at - width) && kept.has(at + width)) next.add(at);
    }
    kept = next;
  }
  // 線が細くて、ほとんど残らない時は判断しない
  if (kept.size < region.pixels.length * 0.1) return false;

  const total = kept.size;
  let largest = 0;
  while (kept.size) {
    const first = kept.values().next().value;
    kept.delete(first);
    const stack = [first];
    let count = 0;
    while (stack.length) {
      const at = stack.pop();
      count++;
      for (const step of [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1]) {
        if (kept.delete(at + step)) stack.push(at + step);
      }
    }
    largest = Math.max(largest, count);
  }
  return largest < total * 0.6;
}

// 丸や四角の背景の真ん中にあるか（ボタンらしさ）
function hasBackdrop(icon, regions) {
  const a = icon.box;
  const size = Math.max(boxWidth(a), boxHeight(a));
  return regions.some(({ box: b }) => {
    const w = boxWidth(b);
    const h = boxHeight(b);
    return b.x0 < a.x0 && b.x1 > a.x1 && b.y0 < a.y0 && b.y1 > a.y1
      && Math.min(w, h) > size * 1.3 && Math.max(w, h) < size * 5
      && Math.abs(centerX(a) - centerX(b)) < size * 0.35
      && Math.abs(centerY(a) - centerY(b)) < size * 0.35;
  });
}

// 形の似ている度合いと、位置・背景から点数（0〜99）を付ける
function scoreIcon(icon, backdrop, width, height) {
  const x = centerX(icon.box) / width;
  const y = centerY(icon.box) / height;
  // 閉じるボタンは上の隅にあることが多い（下の隅は加点しない）
  const corner = (x > 0.75 || x < 0.25) && y < 0.2;
  const middle = x > 0.25 && x < 0.75 && y > 0.2 && y < 0.8;

  let score = 40 + ((icon.match - MIN_MATCH) / (1 - MIN_MATCH)) * 40;
  if (backdrop) score += 15;
  if (corner) score += 15;
  if (middle && !backdrop) score -= 12;
  return Math.max(0, Math.min(99, Math.round(score)));
}

let templates = null;

function findIcons(image) {
  templates ??= makeTemplates();

  // 大きすぎる画像は縮め、小さい画像は広げてから調べる（小さい×を捨てないため）
  const scale = image.naturalWidth < 1000
    ? 1170 / image.naturalWidth
    : Math.min(1, 1200 / image.naturalWidth);
  const width = Math.round(image.naturalWidth * scale);
  const height = Math.round(image.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  const data = context.getImageData(0, 0, width, height).data;

  const maxSize = Math.round(width * 0.3);
  const maxIcon = width * 0.13;
  const regions = findRegions(data, width, height, maxSize);

  const scored = [];
  // 色で分けた結果と、明るさの差で分けた結果を、それぞれ調べる
  for (const group of [regions, ...findContrastRegions(data, width, height, maxSize)]) {
    for (const region of group) {
      const w = boxWidth(region.box);
      const h = boxHeight(region.box);
      if (w > maxIcon || h > maxIcon || Math.max(w, h) < width * 0.015) continue;

      const grid = toGrid(region.pixels, width, region.box);
      let match = 0;
      for (const t of templates) {
        const ratio = w / h / t.aspect;
        if (ratio >= 0.75 && ratio <= 1.33) match = Math.max(match, similarity(grid, t.grid));
      }
      const icon = { region, box: region.box, match };
      if (match < WEAK_MATCH) continue;
      // 文章の一部や模様に見えるものは、捨てずに「念のため」にする
      const doubtful = match < MIN_MATCH || isInText(icon, group, width) || isBroken(region, width);

      scored.push({
        type: 'close',
        word: '×の形',
        score: scoreIcon(icon, hasBackdrop(icon, regions), width, height),
        doubtful,
        box: {
          x0: icon.box.x0 / scale,
          y0: icon.box.y0 / scale,
          x1: icon.box.x1 / scale,
          y1: icon.box.y1 / scale,
        },
      });
    }
  }

  // 同じ場所を何度も見つけるので、有力な方・点数の高い方だけ残してから数をしぼる
  const all = removeDuplicates(scored
    .map((item) => ({ ...item, weak: item.doubtful || item.score < MIN_SCORE }))
    .filter((item) => item.score >= WEAK_SCORE));
  const best = (weak, limit) => all.filter((item) => item.weak === weak)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return [...best(false, MAX_ICONS), ...best(true, MAX_WEAK)];
}
