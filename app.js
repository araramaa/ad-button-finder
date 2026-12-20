const picker = document.getElementById('picker');
const pickLabel = document.getElementById('pickLabel');
const home = document.getElementById('home');
const viewer = document.getElementById('viewer');
const preview = document.getElementById('preview');
const info = document.getElementById('info');
const errorText = document.getElementById('error');

// 今表示している画像の一時的な住所
let currentUrl = null;

picker.addEventListener('change', () => {
  const file = picker.files[0];
  // 同じ画像をもう一度選んでも反応するように、選択を空に戻す
  picker.value = '';
  if (!file) return;

  const url = URL.createObjectURL(file);
  const image = new Image();

  image.onload = () => {
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = url;

    preview.src = url;
    info.textContent = `画像の大きさ：横 ${image.naturalWidth} × 縦 ${image.naturalHeight}`;
    pickLabel.textContent = '別の画像を選ぶ';
    errorText.hidden = true;
    home.hidden = true;
    viewer.hidden = false;
    analyze(image);
  };

  image.onerror = () => {
    URL.revokeObjectURL(url);
    errorText.textContent = 'この画像は開けませんでした。別の画像を選んでください。';
    errorText.hidden = false;
  };

  image.src = url;
});

const statusText = document.getElementById('status');
const marks = document.getElementById('marks');
const results = document.getElementById('results');

async function analyze(image) {
  clearMarks();
  // 調べている間は、別の画像を選べないようにする
  picker.disabled = true;

  try {
    const found = await detectButtons(image, (message) => { statusText.textContent = message; });
    setMarks(found, image);
  } catch (error) {
    console.error(error);
    // 失敗しても、手で印を付けられるようにする
    setMarks([], image);
    statusText.textContent = '調べられませんでした。インターネットにつながっているか確認して、もう一度画像を選んでください。';
  } finally {
    picker.disabled = false;
  }
}
