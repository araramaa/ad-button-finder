// 画像の文字を読み取り、ボタンの候補を探す
// 使っている部品：Tesseract.js（画像はこの端末の中だけで処理する）

const KEYWORDS = {
  // 「スキップ」は広告を終わらせるボタンなので、閉じる系に入れる
  close: ['close', '閉じる', 'クローズ', 'skip', 'スキップ'],
};

// キーワード以外の文字がこれより多い行は、文章とみなして候補にしない
const MAX_EXTRA_CHARS = 8;

// 大文字小文字、全角半角、小さい「ッャュョ」の読み違いをそろえる
function normalize(text) {
  const large = { 'ッ': 'ツ', 'ャ': 'ヤ', 'ュ': 'ユ', 'ョ': 'ヨ' };
  return text.normalize('NFKC').toLowerCase()
    .replace(/\s/g, '')
    .replace(/[ッャュョ]/g, (c) => large[c]);
}

// 1行を「1文字ごとの文字と位置」の並びにする
function lineToChars(line) {
  const chars = [];
  line.words.forEach((word, wordIndex) => {
    const units = word.symbols?.length ? word.symbols : [word];
    for (const unit of units) {
      for (const c of normalize(unit.text)) {
        chars.push({ c, wordIndex, box: unit.bbox, confidence: unit.confidence });
      }
    }
  });
  return chars;
}

// 英単語が別の単語の一部（nextdoor など）でないかを調べる
function isWholeWord(chars, start, end) {
  const joined = (a, b) =>
    a && b && a.wordIndex === b.wordIndex && /[a-z]/.test(a.c) && /[a-z]/.test(b.c);
  return !joined(chars[start - 1], chars[start]) && !joined(chars[end - 1], chars[end]);
}

function findInLine(line) {
  const chars = lineToChars(line);
  const text = chars.map((x) => x.c).join('');
  const found = [];

  for (const [type, words] of Object.entries(KEYWORDS)) {
    for (const word of words) {
      const key = normalize(word);
      let start = text.indexOf(key);
      for (; start !== -1; start = text.indexOf(key, start + 1)) {
        const end = start + key.length;
        const extra = text.length - key.length;
        if (extra > MAX_EXTRA_CHARS) continue;
        if (/^[a-z]+$/.test(key) && !isWholeWord(chars, start, end)) continue;

        const part = chars.slice(start, end);
        const read = part.reduce((sum, x) => sum + x.confidence, 0) / part.length;
        found.push({
          type,
          word,
          // 信頼度：読み取りの確かさから、周りの文字の多さを少し引く
          score: Math.max(0, Math.round(read - extra * 3)),
          box: {
            x0: Math.min(...part.map((x) => x.box.x0)),
            y0: Math.min(...part.map((x) => x.box.y0)),
            x1: Math.max(...part.map((x) => x.box.x1)),
            y1: Math.max(...part.map((x) => x.box.y1)),
          },
        });
      }
    }
  }
  return found;
}

// 同じ場所の候補は、信頼度の高い方だけ残す
function removeDuplicates(candidates) {
  const overlaps = (a, b) =>
    a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const kept = [];
  // 有力なものを先に、その中では点数の高い順に調べる
  const order = (a, b) => Number(!!a.weak) - Number(!!b.weak) || b.score - a.score;
  for (const item of [...candidates].sort(order)) {
    if (!kept.some((k) => k.type === item.type && overlaps(k.box, item.box))) {
      kept.push(item);
    }
  }
  return kept.sort((a, b) => a.box.y0 - b.box.y0);
}

// 画面の中から「同じ色でぬられた小さな四角（ボタンらしい場所）」を探す
function findPanels(image) {
  const scale = 4; // 4分の1に縮めて調べる（速くするため）
  const W = Math.floor(image.naturalWidth / scale);
  const H = Math.floor(image.naturalHeight / scale);
  if (!W || !H) return [];
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, W, H);
  const p = context.getImageData(0, 0, W, H).data;

  const seen = new Uint8Array(W * H);
  const panels = [];
  for (let start = 0; start < W * H; start++) {
    if (seen[start]) continue;
    seen[start] = 1;
    const base = [p[start * 4], p[start * 4 + 1], p[start * 4 + 2]];
    const stack = [start];
    let x0 = W, y0 = H, x1 = 0, y1 = 0, count = 0;
    while (stack.length) {
      const at = stack.pop();
      const x = at % W;
      const y = (at - x) / W;
      count++;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
      for (const next of [x > 0 ? at - 1 : -1, x < W - 1 ? at + 1 : -1, at - W, at + W]) {
        if (next < 0 || next >= W * H || seen[next]) continue;
        const i = next * 4;
        if (Math.abs(p[i] - base[0]) + Math.abs(p[i + 1] - base[1]) + Math.abs(p[i + 2] - base[2]) > 36) continue;
        seen[next] = 1;
        stack.push(next);
      }
    }
    const width = x1 - x0;
    const height = y1 - y0;
    const fill = count / (width * height);
    if (width >= 12 && width <= W * 0.95 && height >= 8 && height <= 75 && fill >= 0.45) {
      panels.push({ x: x0 * scale, y: y0 * scale, width: width * scale, height: height * scale, color: base, fill });
    }
  }
  // 調べる数が多すぎると遅くなるので、形がはっきりしたものから40個まで
  return panels.sort((a, b) => b.fill - a.fill).slice(0, 40);
}

const PADDING = 20;

// 四角の中を「背景は白、文字は黒」にそろえる（色つきのボタンや白い文字のため）
function cutPanel(image, panel) {
  const canvas = document.createElement('canvas');
  canvas.width = panel.width + PADDING * 2;
  canvas.height = panel.height + PADDING * 2;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, panel.x, panel.y, panel.width, panel.height,
    PADDING, PADDING, panel.width, panel.height);
  const data = context.getImageData(PADDING, PADDING, panel.width, panel.height);
  const p = data.data;
  for (let i = 0; i < p.length; i += 4) {
    const difference = Math.abs(p[i] - panel.color[0])
      + Math.abs(p[i + 1] - panel.color[1]) + Math.abs(p[i + 2] - panel.color[2]);
    p[i] = p[i + 1] = p[i + 2] = 255 - Math.min(255, difference);
  }
  context.putImageData(data, PADDING, PADDING);
  return canvas;
}

// すぐ隣に単語がある×は、文章やほかのボタン（「× Not interested」など）の一部とみなす
function isBesideWord(box, words) {
  const height = box.y1 - box.y0;
  const y = (box.y0 + box.y1) / 2;
  return words.some((word) => {
    const b = word.bbox;
    const gap = Math.max(b.x0 - box.x1, box.x0 - b.x1);
    return word.confidence >= 80 && /\p{L}{3}/u.test(word.text)
      && y > b.y0 && y < b.y1
      && b.y1 - b.y0 < height * 2.5
      && gap >= 0 && gap < height * 2;
  });
}

let workerPromise = null;
let report = () => {};

function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const worker = await Tesseract.createWorker(['jpn', 'eng'], 1, {
        logger: (m) => report(m),
      });
      return worker;
    })();
    // 失敗したら、次の回にもう一度準備できるようにする
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

// 写真のように大きい画像は、縮めてから調べる（文字の読み取りが速くなる）
// iPhoneのスクリーンショットは、そのままの大きさで調べる
const MAX_PIXELS = 3700000; // 調べる画像の点の数の上限
const PHOTO_PIXELS = 2000000; // 上限を超える画像は、この点の数まで縮める

function shrink(image) {
  const pixels = image.naturalWidth * image.naturalHeight;
  if (pixels <= MAX_PIXELS) return { target: image, scale: 1 };
  const scale = Math.sqrt(PHOTO_PIXELS / pixels);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  // ほかの処理が画像と同じように扱えるようにする
  canvas.naturalWidth = canvas.width;
  canvas.naturalHeight = canvas.height;
  return { target: canvas, scale };
}

// 表示や保存に使う元の画像は変えず、見つけた位置だけを元の大きさに直す
async function detectButtons(original, onProgress) {
  const { target: image, scale } = shrink(original);
  if (typeof Tesseract === 'undefined') throw new Error('部品を読み込めていません');

  report = () => {};
  onProgress('準備しています…（初回は時間がかかります）');
  const worker = await getWorker();
  const candidates = [];
  const words = []; // 読み取れた単語（×が文章の一部かを調べる）

  // 画像1枚（または一部分）を読み、見つかった位置を元の画像の位置に直す
  async function read(target, offsetX, offsetY) {
    const { data } = await worker.recognize(target, {}, { blocks: true });
    for (const block of data.blocks ?? []) {
      for (const paragraph of block.paragraphs) {
        for (const line of paragraph.lines) {
          for (const word of line.words) {
            const { x0, y0, x1, y1 } = word.bbox;
            words.push({
              text: word.text,
              confidence: word.confidence,
              bbox: { x0: x0 + offsetX, y0: y0 + offsetY, x1: x1 + offsetX, y1: y1 + offsetY },
            });
          }
          for (const item of findInLine(line)) {
            const { x0, y0, x1, y1 } = item.box;
            item.box = { x0: x0 + offsetX, y0: y0 + offsetY, x1: x1 + offsetX, y1: y1 + offsetY };
            candidates.push(item);
          }
        }
      }
    }
  }

  // 1. 画面全体（11 = あちこちに散らばった文字を探す設定）
  onProgress('画面全体を調べています…');
  await worker.setParameters({ tessedit_pageseg_mode: '11' });
  await read(image, 0, 0);

  // 2. ボタンらしい四角を1つずつ（7 = 1行の文字として読む設定）
  const panels = findPanels(image);
  await worker.setParameters({ tessedit_pageseg_mode: '7' });
  for (const [index, panel] of panels.entries()) {
    onProgress(`ボタンらしい場所を調べています… ${index + 1}/${panels.length}`);
    await read(cutPanel(image, panel), panel.x - PADDING, panel.y - PADDING);
  }

  // 3. ×の形（icons.js）
  onProgress('記号を調べています…');
  // 単語の隣の×は「念のため」にする
  candidates.push(...findIcons(image)
    .map((icon) => ({ ...icon, weak: icon.weak || isBesideWord(icon.box, words) })));

  return removeDuplicates(candidates).map((item) => ({
    ...item,
    box: {
      x0: item.box.x0 / scale,
      y0: item.box.y0 / scale,
      x1: item.box.x1 / scale,
      y1: item.box.y1 / scale,
    },
  }));
}
