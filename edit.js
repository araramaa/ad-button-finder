// 印の表示、手直し（追加・移動・削除）、画像の保存と共有
// app.js のあとに読み込む

const tools = document.getElementById('tools');
const addButton = document.getElementById('addButton');
const deleteButton = document.getElementById('deleteButton');
const saveButton = document.getElementById('saveButton');
const shareButton = document.getElementById('shareButton');
const stage = document.getElementById('stage');

let items = [];        // 今ある印
let shownImage = null; // 今表示している画像
let selected = null;   // 選んでいる印
let adding = false;    // 「追加」の待ち受け中か

// 新しい画像を調べ始める時に、前の印を片付ける
function clearMarks() {
  items = [];
  selected = null;
  adding = false;
  tools.hidden = true;
  marks.replaceChildren();
  results.replaceChildren();
}

function setMarks(found, image) {
  clearMarks();
  items = found;
  shownImage = image;
  tools.hidden = false;
  render();
}

// 位置は画像に対する割合で指定する（表示の大きさが変わってもずれない）
function place(mark, box) {
  mark.style.left = `${(box.x0 / shownImage.naturalWidth) * 100}%`;
  mark.style.top = `${(box.y0 / shownImage.naturalHeight) * 100}%`;
  mark.style.width = `${((box.x1 - box.x0) / shownImage.naturalWidth) * 100}%`;
  mark.style.height = `${((box.y1 - box.y0) / shownImage.naturalHeight) * 100}%`;
}

function render() {
  marks.replaceChildren();
  results.replaceChildren();

  items.forEach((item, index) => {
    const mark = document.createElement('div');
    mark.className = `mark ${item.weak ? 'weak' : item.type}`;
    mark.classList.toggle('selected', item === selected);
    mark.dataset.n = index + 1;
    place(mark, item.box);
    // ボタンの中心から広がる波紋（2つを時間差で出す）
    for (let i = 0; i < 2; i++) {
      const ripple = document.createElement('span');
      ripple.className = 'ripple';
      mark.append(ripple);
    }
    enableDrag(mark, item);
    marks.append(mark);

    const row = document.createElement('li');
    row.className = item.weak ? 'weak' : item.type;
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', item === selected);
    button.textContent = item.score === null
      ? `${index + 1}. 手で追加した印`
      : `${index + 1}. ${item.weak ? '念のため' : '有力'}「${item.word}」 信頼度 ${item.score}`;
    button.addEventListener('click', () => select(item));
    row.append(button);
    results.append(row);
  });

  deleteButton.disabled = !selected;
  addButton.setAttribute('aria-pressed', adding);
  stage.classList.toggle('adding', adding);

  const weakCount = items.filter((item) => item.weak).length;
  statusText.textContent = adding
    ? '画像の、印を付けたい場所を押してください'
    : items.length
      ? `閉じるボタンの候補：有力 ${items.length - weakCount}件／念のため ${weakCount}件`
      : '候補はありません。「印を追加」で自分で付けられます';
}

function select(item) {
  selected = item;
  adding = false;
  render();
}

// 画面を押した位置を、元の画像の位置に直す
function toImagePoint(event) {
  const rect = preview.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * shownImage.naturalWidth,
    y: ((event.clientY - rect.top) / rect.height) * shownImage.naturalHeight,
  };
}

// 中心と大きさから四角を作る（画像の外にはみ出さないようにする）
function boxAt(x, y, width, height) {
  const x0 = Math.max(0, Math.min(shownImage.naturalWidth - width, x - width / 2));
  const y0 = Math.max(0, Math.min(shownImage.naturalHeight - height, y - height / 2));
  return { x0, y0, x1: x0 + width, y1: y0 + height };
}

function enableDrag(mark, item) {
  mark.addEventListener('pointerdown', (event) => {
    if (adding) return;
    event.preventDefault();
    mark.setPointerCapture(event.pointerId);
    const start = toImagePoint(event);
    const box = { ...item.box };

    const move = (e) => {
      const now = toImagePoint(e);
      item.box = boxAt(
        (box.x0 + box.x1) / 2 + now.x - start.x,
        (box.y0 + box.y1) / 2 + now.y - start.y,
        box.x1 - box.x0,
        box.y1 - box.y0,
      );
      place(mark, item.box);
    };
    const end = () => {
      mark.removeEventListener('pointermove', move);
      select(item);
    };
    mark.addEventListener('pointermove', move);
    mark.addEventListener('pointerup', end, { once: true });
    mark.addEventListener('pointercancel', end, { once: true });
  });
}

stage.addEventListener('click', (event) => {
  if (!adding) return;
  const point = toImagePoint(event);
  const size = shownImage.naturalWidth * 0.08;
  const item = { type: 'close', word: '', score: null, box: boxAt(point.x, point.y, size, size) };
  items.push(item);
  select(item);
});

addButton.addEventListener('click', () => {
  adding = !adding;
  selected = null;
  render();
});

deleteButton.addEventListener('click', () => {
  items = items.filter((item) => item !== selected);
  selected = null;
  render();
});

// 元の画像はそのままで、印を描いた「別の画像」を作る
function makeMarkedImage() {
  const canvas = document.createElement('canvas');
  canvas.width = shownImage.naturalWidth;
  canvas.height = shownImage.naturalHeight;
  const g = canvas.getContext('2d');
  g.drawImage(shownImage, 0, 0);

  const color = getComputedStyle(document.documentElement).getPropertyValue('--close-color').trim();
  const line = Math.max(3, canvas.width * 0.008);

  for (const { box, weak } of items) {
    const x = (box.x0 + box.x1) / 2;
    const y = (box.y0 + box.y1) / 2;
    const radius = Math.max(box.x1 - box.x0, box.y1 - box.y0, canvas.width * 0.06);
    // 波紋の一瞬を、輪を3つ重ねて表す
    // 「念のため」の候補は、細いオレンジの輪を1つだけ
    const rings = weak ? [[0.85, 1]] : [[0.85, 1], [1.3, 0.6], [1.8, 0.3]];
    rings.forEach(([scale, alpha]) => {
      g.globalAlpha = alpha;
      // 白いふちを付けてから、色の線を描く
      for (const [style, width] of [['#fff', line * 1.6], [weak ? '#ff9500' : color, line]]) {
        g.strokeStyle = style;
        g.lineWidth = width;
        g.beginPath();
        g.arc(x, y, radius * scale, 0, Math.PI * 2);
        g.stroke();
      }
    });
  }
  g.globalAlpha = 1;

  // 共有はボタンを押した直後でないと動かないので、待たずに作る
  const binary = atob(canvas.toDataURL('image/png').split(',')[1]);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new File([bytes], 'ad-marked.png', { type: 'image/png' });
}

saveButton.addEventListener('click', () => {
  const url = URL.createObjectURL(makeMarkedImage());
  const link = document.createElement('a');
  link.href = url;
  link.download = 'ad-marked.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});

// 共有に対応していない環境では、ボタンを出さない
const testFile = new File([''], 'test.png', { type: 'image/png' });
shareButton.hidden = !navigator.canShare?.({ files: [testFile] });

shareButton.addEventListener('click', async () => {
  try {
    await navigator.share({ files: [makeMarkedImage()] });
  } catch (error) {
    // 共有をやめただけの時は、何も表示しない
    if (error.name !== 'AbortError') statusText.textContent = '共有できませんでした。「画像を保存」を使ってください。';
  }
});
