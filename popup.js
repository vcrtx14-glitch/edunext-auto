// EduNext Auto - popup.js v2.4.1 (giao diện ngang; logic lưu cấu hình giữ như v2.0.0)
const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;

// ==================== TIỆN ÍCH ====================
let flashTimer = null, flashing = false;
function flash(msg) { // báo ngắn ở ô trạng thái
  flashing = true;
  $('stText').textContent = msg;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { flashing = false; refresh(); }, 2500);
}
function iconFor(title) {
  const t = (title || '').toLowerCase();
  if (/tin học|tin hoc|tin\b/.test(t)) return '#i-laptop';
  if (/toán|toan/.test(t)) return '#i-math';
  return '#i-book';
}
const svgUse = (href, cls = 'stk') => `<svg class="${cls}" viewBox="0 0 64 64"><use href="${href}"/></svg>`;

// ==================== KHUNG: tự co vừa cửa sổ + cửa sổ lớn ====================
const IS_BIG = /[?&]big=1/.test(location.search);
document.documentElement.classList.toggle('big', IS_BIG);
// Popup cố định 720x560; khi trình duyệt/Windows phóng to khiến popup bị cắt thì thu nhỏ cho vừa.
// Cửa sổ lớn: phóng/thu theo kích thước cửa sổ.
function fitToWindow() {
  const w = window.innerWidth, h = window.innerHeight;
  if (w < 300 || h < 300) return; // chưa có kích thước thật
  const z = Math.min(w / 720, h / 560);
  document.body.style.zoom = IS_BIG ? String(Math.max(0.6, Math.min(2, z))) : String(Math.min(1, z));
}
window.addEventListener('resize', fitToWindow);
window.addEventListener('load', () => { fitToWindow(); setTimeout(fitToWindow, 300); });
// Tab EduNext đang mở (trong cửa sổ lớn thì lấy tab đang xem của cửa sổ trình duyệt thường)
async function getTab() {
  let [t] = IS_BIG ? [] : await chrome.tabs.query({ active: true, currentWindow: true });
  if (!t) {
    const all = await chrome.tabs.query({ active: true, windowType: 'normal' });
    t = all.find(x => /fpt\.edu\.vn/.test(x.url || '')) || all[0];
  }
  return t;
}
if (IS_BIG) $('bigWinBtn').style.display = 'none';
$('bigWinBtn').addEventListener('click', () => {
  chrome.windows.create({ url: chrome.runtime.getURL('popup.html?big=1'), type: 'popup', width: 1000, height: 800 });
  window.close();
});

// ==================== BẢNG CON ====================
document.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', (e) => {
  e.stopPropagation();
  $(el.dataset.open).classList.add('open');
}));
document.querySelectorAll('.back').forEach(b => b.addEventListener('click', () => b.closest('.panel').classList.remove('open')));

// ==================== CẤU HÌNH AI ====================
const AI_DEFAULTS = { geminiKey: '', geminiModel: 'gemini-3.5-flash-lite' };
const fixModel = (m) => (m || '').trim().replace(/^gemini-2\.5-/, 'gemini-3.5-') || AI_DEFAULTS.geminiModel;
async function loadAI() {
  const d = await store.get(AI_DEFAULTS);
  $('geminiKey').value = d.geminiKey;
  $('geminiModel').value = fixModel(d.geminiModel);
}
$('saveBtn').addEventListener('click', async () => {
  const key = $('geminiKey').value.trim();
  if (!key) { $('saveBtn').textContent = 'Chưa nhập key!'; setTimeout(() => { $('saveBtn').textContent = 'Lưu cấu hình'; }, 1800); return; }
  await store.set({ provider: 'gemini', geminiKey: key, geminiModel: fixModel($('geminiModel').value) });
  $('geminiModel').value = fixModel($('geminiModel').value);
  $('saveBtn').textContent = 'Đã lưu ✓';
  setTimeout(() => { $('saveBtn').textContent = 'Lưu cấu hình'; }, 1500);
});document.querySelectorAll('.eye').forEach(btn => btn.addEventListener('click', () => {
  const inp = $(btn.dataset.target);
  inp.type = inp.type === 'password' ? 'text' : 'password';
}));

// ==================== CHẾ ĐỘ ====================
const MODE_NAME = { answer: 'Chỉ trả lời', course: 'Nhiều bài', subjects: 'Nhiều môn' };
document.querySelectorAll('[data-mode]').forEach(t => t.addEventListener('click', async () => {
  const mode = t.dataset.mode;
  if (mode === 'answer') {
    await store.set({ autoCourse: false, autoSubjects: false, ednxCurrent: '' });
  } else if (mode === 'course') {
    await store.set({ autoCourse: true, autoSubjects: false, ednxCurrent: '', ednxLessonsDone: 0, ednxLessonEpoch: Date.now() });
  } else {
    const d = await store.get({ ednxCourses: [], ednxPicked: [] });
    const queue = d.ednxCourses.map(c => c.code).filter(c => d.ednxPicked.includes(c));
    if (!queue.length) { flash('⚠️ Chưa tick môn nào'); return; }
    await store.set({ autoSubjects: true, ednxQueue: queue, ednxCurrent: '', autoCourse: true, ednxLessonsDone: 0, ednxLessonEpoch: Date.now() });
    flash(`Hàng chờ: ${queue.length} môn`);
  }
  refresh();
}));

$('maxLessons').addEventListener('change', (e) => {
  const v = Math.max(1, Math.min(50, Number(e.target.value) || 3));
  e.target.value = v;
  store.set({ maxLessons: v });
});

// ==================== NÚT LỚN (Auto Answer) ====================
$('bigBtn').addEventListener('click', async (e) => {
  e.stopPropagation();
  const { autoAnswerEnabled } = await store.get({ autoAnswerEnabled: false });
  // bật lại: xoá môn "đang chạy dở" còn sót để bot mở lại môn đầu hàng chờ
  await store.set(autoAnswerEnabled ? { autoAnswerEnabled: false } : { autoAnswerEnabled: true, ednxCurrent: '' });
  setTimeout(refresh, 400);
});

// ==================== TỰ ĐỘNG (khung chọn, Gợi ý) ====================
document.querySelectorAll('[data-flag]').forEach(b => b.addEventListener('click', async () => {
  const k = b.dataset.flag;
  const cur = await store.get({ autoCard: true, autoHint: false });
  await store.set({ [k]: !cur[k] });
  refresh();
}));

// ==================== MÔN HỌC ====================
let coursesKey = '';
function renderCourses(d) {
  const key = JSON.stringify([d.ednxCourses, d.ednxPicked, d.ednxQueue, d.ednxCurrent, d.autoSubjects]);
  if (key === coursesKey) return; // không đổi: không vẽ lại (giữ vị trí cuộn)
  coursesKey = key;
  const box = $('courseList');
  if (!d.ednxCourses.length) {
    box.innerHTML = '<div class="empty">Chưa đọc được môn nào. Mở trang My Courses rồi mở lại popup.</div>';
    return;
  }
  box.textContent = '';
  for (const c of d.ednxCourses) {
    const picked = d.ednxPicked.includes(c.code);
    const running = d.ednxCurrent === c.code;
    const queued = !running && d.autoSubjects && d.ednxQueue.includes(c.code);
    const row = document.createElement('div');
    row.className = 'course';
    row.innerHTML = `<div class="c-ic">${running ? '<span class="rar ssr">ĐANG</span>' : queued ? '<span class="rar sr">CHỜ</span>' : ''}${svgUse(iconFor(c.title))}</div>
      <div class="c-main"><div class="c-name wrap"></div><div class="c-row"><span class="c-pill">Mã</span><span class="c-code"></span></div></div>
      <button class="gbtn ${picked ? '' : 'off'}">${picked ? '✓ Đã chọn' : 'Chọn'}</button>`;
    row.querySelector('.c-name').textContent = c.title || c.code;
    row.querySelector('.c-name').title = c.title || c.code;
    row.querySelector('.c-code').textContent = c.code;
    row.querySelector('button').addEventListener('click', async () => {
      const cur = (await store.get({ ednxPicked: [] })).ednxPicked;
      await store.set({ ednxPicked: picked ? cur.filter(x => x !== c.code) : cur.concat(c.code) });
    });
    box.appendChild(row);
  }
}

// ==================== BÀI HỌC (tick bài) ====================
let lessonsKey = '';
function renderLessons(d) {
  const subj = d.ednxSubject;
  const list = (d.ednxLessonLists || {})[subj] || [];
  const picks = (d.ednxLessonPicks || {})[subj] || [];
  const key = JSON.stringify([subj, list, picks]);
  if (key === lessonsKey) return;
  lessonsKey = key;
  $('lessonSec').textContent = subj ? `Bài học · ${subj}` : 'Bài học (tick bài muốn tự làm)';
  const box = $('lessonList');
  if (!list.length) {
    box.innerHTML = '<div class="empty">Chưa đọc được bài nào. Mở khung "Course Lesson List" của môn rồi mở lại popup.</div>';
    return;
  }
  box.textContent = '';
  for (const l of list) {
    const on = picks.includes(l.key);
    const row = document.createElement('div');
    row.className = 'course lesson';
    row.innerHTML = `<div class="c-main"><div class="c-name wrap"></div></div><button class="gbtn ${on ? '' : 'off'}">${on ? '✓ Đã chọn' : 'Chọn'}</button>`;
    row.querySelector('.c-name').textContent = l.label;
    row.querySelector('.c-name').title = l.label;
    row.querySelector('button').addEventListener('click', () => setLessonPicks(subj, on ? picks.filter(x => x !== l.key) : picks.concat(l.key)));
    box.appendChild(row);
  }
}
async function setLessonPicks(subj, arr) {
  const cur = (await store.get({ ednxLessonPicks: {} })).ednxLessonPicks || {};
  await store.set({ ednxLessonPicks: Object.assign({}, cur, { [subj]: arr }) });
}
async function allLessonKeys() {
  const d = await store.get({ ednxLessonLists: {}, ednxSubject: '' });
  return { subj: d.ednxSubject, keys: ((d.ednxLessonLists || {})[d.ednxSubject] || []).map(l => l.key) };
}
$('lessonAllBtn').addEventListener('click', async () => { const { subj, keys } = await allLessonKeys(); if (keys.length) setLessonPicks(subj, keys); });
$('lessonNoneBtn').addEventListener('click', async () => { const { subj } = await allLessonKeys(); setLessonPicks(subj, []); });

// ==================== ẢNH NỀN ====================
function applyBg(d) {
  const has = !!d.waifuImg;
  $('bgImg').style.backgroundImage = has ? `url("${d.waifuImg}")` : 'none';
  $('bgShade').style.opacity = has ? String((Number(d.bgOpacity) || 0) / 100) : '0';
  $('bgHint').hidden = has;
  $('bgOpacity').value = d.bgOpacity;
  $('bgOpacityVal').textContent = d.bgOpacity;
  // phóng to + vị trí ảnh (cắt theo khung cột trái)
  const sc = Math.max(100, Math.min(300, Number(d.bgScale) || 100)) / 100;
  const x = Math.max(0, Math.min(100, d.bgX === undefined ? 50 : Number(d.bgX)));
  const y = Math.max(0, Math.min(100, Number(d.bgY) || 0));
  $('bgImg').style.backgroundPosition = `${x}% ${y}%`;
  $('bgImg').style.transformOrigin = `${x}% ${y}%`;
  $('bgImg').style.transform = sc === 1 ? '' : `scale(${sc})`;
  for (const [id, v] of [['bgScale', Math.round(sc * 100)], ['bgX', x], ['bgY', y]]) {
    if (document.activeElement !== $(id)) $(id).value = v;
    $(id + 'Val').textContent = v;
  }
}
// Thu nhỏ ảnh (cạnh dài <= 900px, JPEG 0.85) để lưu gọn trong chrome.storage
function shrinkImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const scale = Math.min(1, 900 / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.naturalWidth * scale));
      c.height = Math.max(1, Math.round(im.naturalHeight * scale));
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Không đọc được ảnh')); };
    im.src = url;
  });
}
$('leftCol').addEventListener('click', (e) => { // bấm vào nền (không phải HUD/nút) để chọn ảnh
  if (e.target.closest('.hud, .big')) return;
  $('avatarFile').click();
});
$('pickImgBtn').addEventListener('click', () => $('avatarFile').click());
$('avatarFile').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try { await store.set({ waifuImg: await shrinkImageFile(file) }); }
  catch (err) { flash('❌ ' + err.message); }
  e.target.value = '';
});
$('removeImgBtn').addEventListener('click', () => store.set({ waifuImg: '' }));
$('bgOpacity').addEventListener('input', (e) => store.set({ bgOpacity: Number(e.target.value) }));
$('bgScale').addEventListener('input', (e) => store.set({ bgScale: Number(e.target.value) }));
$('bgX').addEventListener('input', (e) => store.set({ bgX: Number(e.target.value) }));
$('bgY').addEventListener('input', (e) => store.set({ bgY: Number(e.target.value) }));
$('resetImgBtn').addEventListener('click', () => store.set({ bgScale: 100, bgX: 50, bgY: 0 }));

// ==================== NHẬT KÝ ====================
function lineClass(l) {
  if (/❌|⏹️|lỗi/i.test(l)) return 'err';
  if (/✅|📨|✍️|📸/.test(l)) return 'ok';
  if (/⏳|⏰|⚠️|🔄|👉/.test(l)) return 'wait';
  if (/🤖|📤|🏷️/.test(l)) return 'ai';
  return '';
}
function renderLogs(logs) {
  const box = $('logContainer');
  box.textContent = '';
  for (const l of logs) {
    const d = document.createElement('div');
    d.className = 'log-line ' + lineClass(l);
    d.textContent = l;
    box.appendChild(d);
  }
  box.scrollTop = box.scrollHeight;
}
const logText = async () => ((await store.get({ logs: [] })).logs || []).join('\n');
$('errOnlyBtn').addEventListener('click', () => {
  const on = $('logContainer').classList.toggle('only-err');
  $('errOnlyBtn').classList.toggle('off', !on);
});
$('clearLogBtn').addEventListener('click', () => store.set({ logs: [] }));
$('saveLogBtn').addEventListener('click', async () => {
  const url = URL.createObjectURL(new Blob([await logText()], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `super-creek-log-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$('copyLogBtn').addEventListener('click', async () => {
  await navigator.clipboard.writeText(await logText());
  $('copyLogText').textContent = 'Đã chép ✓';
  setTimeout(() => { $('copyLogText').innerHTML = 'Sao chép<br>nhật ký'; }, 1500);
});
$('dumpDomBtn').addEventListener('click', async () => {
  const tab = await getTab();
  if (!tab?.id) return;
  chrome.tabs.sendMessage(tab.id, { type: 'DUMP_DOM' }, (resp) => {
    void chrome.runtime.lastError;
    flash(resp ? '🔍 Đã ghi chẩn đoán vào nhật ký' : '⚠️ Trang chưa phản hồi');
    if (resp) $('pLog').classList.add('open');
  });
});

// ==================== TRẠNG THÁI & TIẾN ĐỘ ====================
const STATE_TEXT = {
  IDLE: 'Đang chờ tin nhắn mới~', WAIT_STABLE: 'Đang đợi bot nói xong...', ASKING: 'Đang hỏi AI...',
  FILLING: 'Đang điền đáp án!', SUBMITTING: 'Đang nộp đáp án!', WAIT_NEW: 'Đã nộp, chờ tin tiếp~', STOPPED: 'Đã dừng'
};
const STATE_DEFAULTS = {
  autoAnswerEnabled: false, autoCard: true, autoHint: false, autoCourse: false, autoSubjects: false, maxLessons: 3,
  ednxLessonsDone: 0, ednxLessonEpoch: 0, ednxQueue: [], ednxCurrent: '', ednxCourses: [], ednxPicked: [],
  ednxSubject: '', ednxLessonLists: {}, ednxLessonPicks: {},
  waifuImg: '', bgOpacity: 20, bgScale: 100, bgX: 50, bgY: 0
};
let lastStatus = null, reinjectTried = false;

function askStatus() {
  return new Promise(async (resolve) => {
    const tab = await getTab();
    if (!tab?.id) return resolve({ err: 'Không có tab nào' });
    chrome.tabs.sendMessage(tab.id, { type: 'GET_STATUS' }, (resp) => {
      if (!chrome.runtime.lastError && resp) { reinjectTried = false; return resolve(resp); }
      if (reinjectTried) return resolve({ err: 'Chưa kết nối trang, thử F5' });
      reinjectTried = true;
      chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] })
        .then(() => resolve({ err: 'Đang kết nối trang...' }))
        .catch(() => resolve({ err: 'Mở trang EduNext rồi thử lại' }));
    });
  });
}

function renderHUD(d, st) {
  const mode = d.autoSubjects ? 'subjects' : d.autoCourse ? 'course' : 'answer';
  document.querySelectorAll('[data-mode]').forEach(t => t.classList.toggle('sel', t.dataset.mode === mode));
  $('ribbon').textContent = 'Chế độ: ' + MODE_NAME[mode];
  $('maxLessonsTile').textContent = 'Số bài: ' + d.maxLessons;
  if (document.activeElement !== $('maxLessons')) $('maxLessons').value = d.maxLessons;

  // nút lớn
  $('bigBtn').classList.toggle('on', d.autoAnswerEnabled);
  $('bigWord').textContent = d.autoAnswerEnabled ? 'ĐANG CHẠY' : 'AUTO ANSWER';

  // Lượt
  const cap = d.autoCourse ? 40 : 10;
  const turns = st && !st.err ? (st.turns || 0) : 0;
  const left = Math.max(0, cap - turns); // thanh trừ dần: còn bao nhiêu lượt
  $('turnVal').textContent = `${left}/${cap}`;
  $('turnBar').style.width = (left / cap * 100) + '%';
  $('turnBar').classList.toggle('low', left / cap <= 0.25);
  const running = !!(st && st.running);
  if (running && d.autoCourse && d.ednxLessonEpoch) {
    const s = Math.max(0, Math.floor((Date.now() - d.ednxLessonEpoch) / 1000));
    $('clock').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  } else $('clock').textContent = '--:--';

  // Bài
  const pickedN = ((d.ednxLessonPicks || {})[d.ednxSubject] || []).length;
  const max = pickedN || d.maxLessons, done = Math.min(d.ednxLessonsDone, max);
  const remain = Math.max(0, max - done); // trừ dần: còn bao nhiêu bài
  $('lessonVal').textContent = `${remain}/${max}`;
  const n = Math.min(max, 10), on = Math.round(remain / max * n);
  $('pips').innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < on ? 'on' : ''}"></i>`).join('');

  // Môn
  const cur = d.ednxCourses.find(c => c.code === d.ednxCurrent);
  const rest = d.ednxQueue.filter(c => c !== d.ednxCurrent).length;
  $('subjText').textContent = d.ednxCurrent ? `${cur ? cur.title : d.ednxCurrent}${rest ? ' · +' + rest : ''}`
    : d.autoSubjects ? `Hàng chờ: ${d.ednxQueue.length} môn` : MODE_NAME[mode];
  $('chipIcon').setAttribute('href', iconFor(cur ? cur.title : ''));

  // Trạng thái
  if (!flashing) {
    let text, led = '';
    if (st && st.err) { text = st.err; led = 'err'; }
    else if (running) { text = STATE_TEXT[st.state] || 'Đang chạy~'; led = 'on'; }
    else if (st && st.state === 'STOPPED') { text = 'Đã dừng'; led = 'err'; }
    else text = d.autoAnswerEnabled ? 'Chờ khung chat...' : 'Đang tắt';
    $('stText').textContent = text;
    $('dot').className = 'led ' + led;
  }

  // Tự động
  document.querySelectorAll('[data-flag]').forEach(b => {
    const v = !!d[b.dataset.flag];
    b.classList.toggle('off', !v);
    b.textContent = v ? '✓ Bật' : 'Tắt';
  });
}

async function refresh() {
  const d = await store.get(STATE_DEFAULTS);
  renderHUD(d, lastStatus);
  renderCourses(d);
  renderLessons(d);
  applyBg(d);
}
async function poll() {
  lastStatus = await askStatus();
  refresh();
}

chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  if (ch.logs) renderLogs(ch.logs.newValue || []);
  if (Object.keys(ch).some(k => k !== 'logs' && k !== 'ednxChatAlive')) refresh();
});

$('verText').textContent = 'v' + chrome.runtime.getManifest().version;
loadAI();
store.get({ logs: [] }).then(d => renderLogs(d.logs || []));
poll();
setInterval(poll, 1500);
