// EduNext Auto - content.js v2.4.1
// Viết lại gọn từ v1.9.5, giữ đủ tính năng: đọc tin bot (chữ + hình/canvas), hỏi AI, điền & nộp,
// khung "Làm rõ ý định", nút "Bắt đầu học", Gợi ý, tự chạy nhiều bài, tự chạy các môn đã tick.
// Sửa lỗi logic: xem STATUS.md mục v2.0.0.
(() => {
if (window.__eduNextAiLoaded) return; // chống chạy trùng trong cùng frame
window.__eduNextAiLoaded = true;

// ==================== HẰNG SỐ ====================
const VERSION = '2.4.1';
const MAX_LOG_LINES = 200;
const MAX_CHAT_TURNS = 10;          // lượt/phiên khi chỉ bật Auto Answer
const COURSE_MAX_TURNS = 40;        // lượt/bài khi tự chạy nhiều bài
const MAX_ERRORS = 3;               // lỗi liên tiếp thì dừng
const WAIT_NEW_MS = 60000;          // chờ tin bot mới sau khi nộp
const MAX_PROMPT_CHARS = 2500;
const POLL_MS = 400;
const IDLE_POLL_MS = 1500;
const STABLE_CONFIRM = 4;           // số lần chữ ký không đổi = bot nói xong
const STABLE_MAX_MS = 30000;
const NUDGE_AFTER_MS = 10000;       // bot báo đúng mà không hỏi tiếp: chờ rồi gửi "tiếp tục"
const NUDGE_TEXT = 'Em hiểu rồi ạ, mình tiếp tục câu tiếp theo nhé.';
const IMG_MIN_PX = 100, IMG_MAX_COUNT = 3, IMG_MAX_BYTES = 4 * 1024 * 1024, IMG_MAX_DIM = 1600, IMG_MAX_SLICES = 3;
const LESSON_MAX_MS = 20 * 60 * 1000;
const CHAT_ALIVE_EVERY_MS = 5000;   // khung có ô chat ghi "còn sống" vào storage
const SUBJECT_REOPEN_MS = 30000;    // môn đang chạy mà không thấy khung chat quá lâu: mở lại

const IS_TOP = window === window.top;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ==================== CHROME AN TOÀN (chịu reload extension) ====================
const chromeOk = () => typeof chrome !== 'undefined' && !!(chrome.runtime && chrome.runtime.id);
function storageGet(defaults, cb) {
  if (!chromeOk()) return cb(defaults);
  try { chrome.storage.local.get(defaults, cb); } catch (e) { cb(defaults); }
}
function storageSet(obj, cb) {
  if (!chromeOk()) return cb && cb();
  try { chrome.storage.local.set(obj, cb); } catch (e) { cb && cb(); }
}
function sendMsg(msg) {
  return new Promise((resolve) => {
    if (!chromeOk()) return resolve(null);
    try {
      chrome.runtime.sendMessage(msg, (resp) => resolve(chrome.runtime.lastError ? null : resp));
    } catch (e) { resolve(null); }
  });
}

// ==================== NHẬT KÝ (hàng đợi, không mất dòng) ====================
let logBuf = [], logFlushing = false, disconnectedLogged = false;
function log(msg) {
  const line = `[${new Date().toLocaleTimeString('vi-VN')}] ${msg}`;
  console.log('[EduAI]', line);
  if (!chromeOk()) {
    if (!disconnectedLogged) { console.warn('[EduAI] Mất kết nối extension, hãy F5'); disconnectedLogged = true; }
    return;
  }
  logBuf.push(line);
  flushLogs();
}
function flushLogs() {
  if (logFlushing || !logBuf.length) return;
  logFlushing = true;
  const batch = logBuf.splice(0);
  storageGet({ logs: [] }, (d) => {
    const logs = (d.logs || []).concat(batch).slice(-MAX_LOG_LINES);
    storageSet({ logs }, () => { logFlushing = false; flushLogs(); });
  });
}

// ==================== TIỆN ÍCH CHỮ / DOM ====================
function normalizeVN(s) {
  return s ? s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().trim() : '';
}
function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
async function sha256(text) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
  } catch (e) { return hash32(text) + hash32(text.split('').reverse().join('')); } // không có crypto.subtle
}
const countLetters = (t) => (t || '').replace(/[^a-zA-ZÀ-ɏḀ-ỿ]/g, '').length;
const bodyText = () => document.body ? normalizeVN(document.body.innerText || document.body.textContent || '') : '';

function isVisible(el) {
  try {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none';
  } catch (e) { return false; }
}
// Tìm phần tử bấm được theo chữ (không dấu, chữ thường): phần tử nhỏ nhất khớp, mới nhất trên trang
function findClickable(re, maxLen = 80) {
  const c = Array.from(document.querySelectorAll('button,[role="button"],a,label,li,div,span,p')).filter(e => {
    const t = normalizeVN(e.textContent || '');
    return t.length <= maxLen && re.test(t) && isVisible(e);
  });
  if (!c.length) return null;
  const leaf = c.filter(e => !c.some(o => o !== e && e.contains(o)));
  const el = leaf[leaf.length - 1];
  return el.closest('button,[role="button"],a,label') || el;
}
const isDisabledEl = (el) => !!(el.disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('[disabled]'));
const btnRe = (words) => new RegExp(`^[^a-z0-9]*${words}[^a-z0-9]*$`);
const RE_START = btnRe('bat dau (hoc|bai tap)');
const RE_NEXT_LESSON = btnRe('hoc bai tiep theo');
const RE_LOAD_LESSONS = btnRe('(re)?load lessons');
const RE_HINT = btnRe('goi y');
const RE_SUBMIT_MODE = btnRe('nop cau tra loi');
const RE_CARD_OPT = /tiep tuc sang phan sau/;
const RE_CARD_OK = /xac nhan lua chon/;

// ==================== Ô CHAT & VÙNG TIN ====================
function findChatInput() {
  return document.querySelector('textarea[placeholder*="câu hỏi của bạn" i]')
    || document.querySelector('textarea[aria-label*="chat" i]');
}
function findMessageContainer(input) {
  const direct = document.querySelector('.chat-messages');
  if (direct) return direct;
  // Dự phòng: tổ tiên cuộn được, chứa ô chat và có khối tin
  let el = input && input.parentElement;
  for (let i = 0; i < 20 && el; i++, el = el.parentElement) {
    const oy = getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight
      && el.querySelector('.user-row, .assistant-row, [class*="message"]')) return el;
  }
  return null;
}
function getChat() {
  const input = findChatInput();
  return { input, container: input ? findMessageContainer(input) : null };
}
// Khối tin ở mọi độ sâu, bỏ khối lồng trong khối khác
function getRows(container) {
  if (!container) return [];
  const all = Array.from(container.querySelectorAll('.assistant-row, .user-row'));
  return all.filter(r => !all.some(o => o !== r && o.contains(r)));
}
function isStudentRow(row) {
  if (row.classList.contains('user-row')) return true;
  const label = row.querySelector('.user-avatar-label, [class*="avatar-label"]');
  return !!(label && normalizeVN(label.textContent) === 'hoc sinh');
}

// ==================== LỌC CHỮ TIN BOT ====================
const RE_HEX_LINE = /^[0-9a-f\-]{16,}$/i;
const RE_TIME_LINE = /^\d{1,2}:\d{2}:\d{2}\s+\d{1,2}\/\d{1,2}\/\d{4}$/;
const NOISE_LABELS = ['hoc sinh', 'feedback', 'sua cong thuc', 'san sang'];
const STATUS_PREFIXES = ['dang xu ly', 'dang phan tich', 'dang suy nghi', 'dang tai'];

function isNoiseLine(line) {
  const t = line.trim();
  return !t || RE_HEX_LINE.test(t) || RE_TIME_LINE.test(t) || /^INT:\s*\w+$/i.test(t) || NOISE_LABELS.includes(normalizeVN(t));
}
const isStatusMessage = (text) => { const n = normalizeVN(text); return !!n && STATUS_PREFIXES.some(p => n.startsWith(p)); };
function stripInlineCodes(text) {
  return (text || '')
    .replace(/\bINT:\s*[A-Z_]+\b/g, ' ')
    .replace(/\d{1,2}:\d{2}:\d{2}\s+\d{1,2}\/\d{1,2}\/\d{4}/g, ' ')
    .replace(/Sửa công thức\s*\(\d+\)/g, ' ')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ' ')
    .replace(/[0-9a-fA-F]{20,}/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function isValidBotText(text) {
  if (!text || isStatusMessage(text)) return false;
  const n = normalizeVN(text);
  if (n.includes('lam ro y dinh') && n.includes('xac nhan lua chon')) return false; // khung chọn: không gửi AI
  return text.length >= 40 && countLetters(text) >= 15 && !RE_HEX_LINE.test(text.trim());
}
function getCleanBotText(row) {
  const box = row.querySelector('.message-container.message-assistant') || row.querySelector('[class*="message-assistant"]');
  if (!box) return '';
  const clone = box.cloneNode(true);
  clone.querySelectorAll('.katex').forEach(k => { const s = document.createElement('span'); s.textContent = k.textContent || ''; k.replaceWith(s); });
  clone.querySelectorAll('.katex-mathml, .katex-html, style, script, .message-intent-badge, [class*="intent-badge"], .feedback-container, [class*="feedback"], time, .message-timestamp, .message-meta-row, [class*="meta-row"]').forEach(e => e.remove());
  let text = stripInlineCodes((clone.textContent || '').split('\n').filter(l => !isNoiseLine(l)).join(' '));
  if (text.length > MAX_PROMPT_CHARS) text = text.slice(0, MAX_PROMPT_CHARS) + '...';
  return text;
}

// ==================== HÌNH TRONG TIN (img, canvas, CSS background, svg) ====================
// Khóa canvas theo NỘI DUNG (thu nhỏ 128x64 rồi băm). blank = canvas chưa vẽ xong.
function canvasContentKey(c) {
  const base = `canvas:${c.width}x${c.height}:`;
  try {
    const W = 128, H = 64, t = document.createElement('canvas');
    t.width = W; t.height = H;
    const ctx = t.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data;
    let sample = '', opaque = 0;
    for (let k = 0; k < d.length; k += 4) {
      if (d[k + 3] > 8) opaque++;
      sample += String.fromCharCode(d[k] >> 4, d[k + 1] >> 4, d[k + 2] >> 4, d[k + 3] >> 6);
    }
    return { key: base + hash32(sample), blank: opaque === 0 };
  } catch (e) {
    const row = c.closest('.assistant-row'); // canvas bị chặn đọc: khóa theo thứ tự khối tin
    return { key: base + 'pos' + (row ? Array.from(document.querySelectorAll('.assistant-row')).indexOf(row) : 0), blank: false };
  }
}
function getImageRefs(row) {
  const refs = [], seen = new Set(), counts = {};
  const push = (type, key, el, src, pending) => {
    if (refs.length >= IMG_MAX_COUNT || seen.has(key)) return;
    seen.add(key);
    counts[type] = (counts[type] || 0) + 1;
    refs.push({ type, key, el, src, pending: !!pending, id: `${type}-${counts[type]}` });
  };
  const skipInside = (el) => { const f = el.closest('.katex, .feedback-container, [class*="feedback"]'); return !!(f && f !== row && row.contains(f)); };
  const visible = (el) => { if (!el.getClientRects().length) return false; const s = getComputedStyle(el); return s.display !== 'none' && s.visibility !== 'hidden'; };
  const big = (r) => r.width >= IMG_MIN_PX && r.height >= IMG_MIN_PX;

  row.querySelectorAll('img').forEach(img => {
    const src = img.currentSrc || img.src;
    const hint = `${img.alt || ''} ${typeof img.className === 'string' ? img.className : ''}`;
    if (!src || skipInside(img) || /avatar|icon|feedback|robot|emoji/i.test(hint)) return;
    if (!img.complete) { if (img.loading === 'lazy') img.loading = 'eager'; push('img', 'img:' + hash32(src), img, src, true); return; }
    if (img.naturalWidth && visible(img) && big(img.getBoundingClientRect())) push('img', 'img:' + hash32(src), img, src, false);
  });
  row.querySelectorAll('canvas').forEach(c => {
    if (skipInside(c) || !visible(c) || c.width < IMG_MIN_PX || c.height < IMG_MIN_PX) return;
    const ck = canvasContentKey(c);
    push('canvas', ck.key, c, null, ck.blank);
  });
  row.querySelectorAll('*').forEach(el => {
    if (refs.length >= IMG_MAX_COUNT) return;
    const bg = getComputedStyle(el).backgroundImage;
    if (!bg || bg === 'none') return;
    const m = bg.match(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/);
    const raw = m ? (m[1] ?? m[2] ?? m[3]) : null;
    if (!raw || skipInside(el) || !visible(el) || !big(el.getBoundingClientRect())) return;
    let abs = raw;
    try { abs = new URL(raw, document.baseURI).href; } catch (e) {}
    push('css', 'css:' + hash32(abs), el, abs, false);
  });
  row.querySelectorAll('svg').forEach((svg, i) => {
    if (skipInside(svg) || !visible(svg) || !big(svg.getBoundingClientRect())) return;
    push('svg', `svg:${i}:` + hash32(svg.outerHTML.slice(0, 3000) + svg.outerHTML.length), svg, null, false);
  });
  return refs;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    const t = setTimeout(() => reject(new Error('hết giờ tải hình')), 8000);
    im.onload = () => { clearTimeout(t); resolve(im); };
    im.onerror = () => { clearTimeout(t); reject(new Error('lỗi tải hình')); };
    im.src = src;
  });
}
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onloadend = () => resolve(fr.result);
    fr.onerror = () => reject(new Error('đọc blob lỗi'));
    fr.readAsDataURL(blob);
  });
}
async function fetchImageInPage(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const resp = await fetch(url, { credentials: 'include', signal: ctl.signal });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const blob = await resp.blob();
    if (!/^image\//i.test(blob.type)) throw new Error('không phải hình');
    return await blobToDataUrl(blob);
  } finally { clearTimeout(t); }
}
async function fetchImageViaBackground(url) {
  const r = await sendMsg({ type: 'FETCH_IMAGE', url });
  if (r && r.dataUrl) return r.dataUrl;
  throw new Error(r && r.error ? r.error : 'background không lấy được hình');
}
function paintToDataUrl(src, w, h, mime = 'image/png', q) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL(mime, q); // ném lỗi nếu canvas bị "tainted" (CORS)
}
async function svgToDataUrl(svg) {
  const rect = svg.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width)), h = Math.max(1, Math.round(rect.height));
  const clone = svg.cloneNode(true);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(w)); clone.setAttribute('height', String(h));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' }));
  try { return paintToDataUrl(await loadImage(url), w * 2, h * 2); } finally { URL.revokeObjectURL(url); }
}
// Thử lần lượt: canvas/svg/data -> fetch trong trang -> qua background -> vẽ lại <img>
async function getRefDataUrl(ref) {
  const attempts = [];
  if (ref.type === 'canvas') attempts.push(['canvas', async () => ref.el.toDataURL('image/png')]);
  else if (ref.type === 'svg') attempts.push(['svg', () => svgToDataUrl(ref.el)]);
  else if (ref.src && ref.src.startsWith('data:')) attempts.push(['data', async () => ref.src]);
  else if (ref.src) {
    attempts.push(['fetch', () => fetchImageInPage(ref.src)], ['background', () => fetchImageViaBackground(ref.src)]);
    if (ref.type === 'img') attempts.push(['canvas', async () => paintToDataUrl(ref.el, ref.el.naturalWidth, ref.el.naturalHeight)]);
  }
  for (const [method, fn] of attempts) {
    try { const d = await fn(); if (d && /^data:image\//i.test(d)) return { dataUrl: d, method }; } catch (e) { /* thử cách sau */ }
  }
  return null;
}
// > 4MB, cạnh dài > 1600px hoặc định dạng lạ -> JPEG (hạ dần chất lượng/kích thước)
async function normalizeImage(dataUrl) {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,/i.exec(dataUrl);
  const bytes = Math.floor((dataUrl.length - (m ? m[0].length : 0)) * 0.75);
  const okMime = !!m && /^image\/(jpeg|png|webp|heic|heif)$/i.test(m[1]);
  let im = null;
  try { im = await loadImage(dataUrl); } catch (e) { /* vd heic: trình duyệt không giải mã được */ }
  if (!im) return (okMime && bytes <= IMG_MAX_BYTES) ? dataUrl : null;
  const w = im.naturalWidth || 1024, h = im.naturalHeight || 1024;
  if (okMime && bytes <= IMG_MAX_BYTES && Math.max(w, h) <= IMG_MAX_DIM) return dataUrl;
  let scale = Math.min(1, IMG_MAX_DIM / Math.max(w, h));
  for (const q of [0.85, 0.7, 0.5]) {
    const out = paintToDataUrl(im, w * scale, h * scale, 'image/jpeg', q);
    const outBytes = Math.floor(out.length * 0.75);
    if (outBytes <= IMG_MAX_BYTES) { log(`[CHAT] 🗜️ Đã thu nhỏ: ${Math.round(bytes / 1024)}KB -> ${Math.round(outBytes / 1024)}KB`); return out; }
    scale *= 0.75;
  }
  return null;
}

// ---------- Chụp khung tin (dự phòng cuối) ----------
function getTopOffset() {
  let x = 0, y = 0, w = window;
  try {
    while (w !== w.top) {
      const fe = w.frameElement;
      if (!fe) return null;
      const r = fe.getBoundingClientRect();
      x += r.left; y += r.top; w = w.parent;
    }
    return { x, y, topW: w.innerWidth, topH: w.innerHeight };
  } catch (e) { return null; }
}
function findScroller(el) {
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}
let lastCaptureAt = 0;
async function captureRowFallback(row) {
  try {
    if (document.visibilityState !== 'visible') { log('[CHAT] ❌ Không chụp được: tab đang ẩn'); return null; }
    const off = getTopOffset();
    if (!off) { log('[CHAT] ❌ Không chụp được: khung nằm trong iframe khác origin'); return null; }
    const scroller = findScroller(row);
    const origPos = scroller ? scroller.scrollTop : window.scrollY;
    const scrollByY = (dy) => scroller ? scroller.scrollBy(0, dy) : window.scrollBy(0, dy);
    const total = row.getBoundingClientRect().height;
    const slices = [];
    let covered = 0, k = 1, width = 0;
    try {
      for (let i = 0; i < IMG_MAX_SLICES; i++) {
        scrollByY(row.getBoundingClientRect().top + covered);
        await sleep(350);
        const r = row.getBoundingClientRect();
        const vTop = Math.max(r.top, 0, -off.y);
        const vBottom = Math.min(r.bottom, window.innerHeight, off.topH - off.y);
        const h = vBottom - vTop;
        if (h < 4) { log('[CHAT] ❌ Khung tin ngoài vùng nhìn, bỏ chụp'); break; }
        const wait = 650 - (Date.now() - lastCaptureAt); // captureVisibleTab ~2 lần/giây
        if (wait > 0) await sleep(wait);
        const shot = await sendMsg({ type: 'CAPTURE_TAB' });
        lastCaptureAt = Date.now();
        if (!shot || !shot.dataUrl) throw new Error(shot && shot.error ? shot.error : 'captureVisibleTab bị từ chối hoặc thất bại');
        const im = await loadImage(shot.dataUrl);
        k = im.naturalWidth / off.topW;
        width = r.width;
        slices.push({ im, sx: (r.left + off.x) * k, sy: (vTop + off.y) * k, sw: r.width * k, sh: h * k, dy: (vTop - r.top) * k });
        covered = Math.max(covered, vBottom - r.top);
        if (covered >= total - 2) break;
      }
    } finally {
      if (scroller) scroller.scrollTop = origPos; else window.scrollTo(window.scrollX, origPos);
    }
    if (!slices.length) return null;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(width * k)); c.height = Math.max(1, Math.round(covered * k));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    for (const s of slices) ctx.drawImage(s.im, s.sx, s.sy, s.sw, s.sh, 0, s.dy, s.sw, s.sh);
    log('[CHAT] 📸 Dùng ảnh chụp khung tin');
    return c.toDataURL('image/jpeg', 0.9);
  } catch (e) { log(`[CHAT] ❌ ${e.message}`); return null; }
}
async function collectImages(msg) {
  const images = [], counts = {};
  for (const ref of msg.refs) {
    if (images.length >= IMG_MAX_COUNT) break;
    let got = await getRefDataUrl(ref), source = ref.type, usedCapture = false;
    if (!got) { // không lấy được hình gốc (CORS/tainted...): chụp cả khung tin
      const shot = await captureRowFallback(msg.row);
      if (!shot) { log(`[CHAT] ❌ Không lấy được hình (${ref.type}): ${(ref.src || '').slice(0, 50)}`); continue; }
      got = { dataUrl: shot, method: 'capture' }; source = 'capture'; usedCapture = true;
    }
    const norm = await normalizeImage(got.dataUrl);
    if (!norm) { log(`[CHAT] ❌ Hình (${ref.type}) không dùng được sau khi thu nhỏ`); continue; }
    counts[source] = (counts[source] || 0) + 1;
    images.push({ dataUrl: norm, source, id: `${source}-${counts[source]}` });
    log(`[CHAT] ✅ Hình ${images.length}/${msg.refs.length}: ${got.method} (${source})`);
    if (usedCapture) break; // ảnh chụp đã gồm mọi hình trong khung tin
  }
  return images;
}

// ==================== TIN BOT CUỐI HỢP LỆ ====================
function getLastValidBotMessage(container) {
  const rows = getRows(container);
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (isStudentRow(row)) continue;
    const text = getCleanBotText(row);
    const refs = getImageRefs(row);
    const textOk = isValidBotText(text);
    const hasImgs = refs.length > 0 && !isStatusMessage(text);
    if (!textOk && !hasImgs) continue;
    if (normalizeVN(text).includes('chatbot co the mac loi')) continue;
    const imageOnly = !textOk && countLetters(text) < 8;
    return { row, rowIndex: i, text: imageOnly ? '' : text, refs, imageOnly, pending: refs.some(r => r.pending) };
  }
  return null;
}
const refsKey = (refs, withPending) => refs.map(r => r.key + (withPending && r.pending ? '!' : '')).join(',');
const msgSig = (m) => { const s = m.text + '\u0001' + refsKey(m.refs, true); return s.length + ':' + hash32(s); };
const msgHashInput = (m) => m.text + '\u0001IMG:' + refsKey(m.refs, false);
const describeMsg = (m) => `${m.imageOnly ? '[chỉ có hình]' : m.text.slice(0, 200)}${m.refs.length ? ` +${m.refs.length} hình (${m.refs.map(r => r.type).join(',')})` : ''}`;
const logBotMsg = (m) => log(`[CHAT] 🔎 Tin bot cuối (${m.row.tagName}.${m.row.className}, ${m.text.length} ký tự): ${describeMsg(m)}`);

// ==================== AI ====================
const SYSTEM_PROMPT = `Bạn là trợ lý học tập THPT FPT. Trả lời JSON: {"type":"answer"|"summary","answer":"...","explanation":"...","kind":"..."}.
Nếu không thể trả lời hoặc nội dung không cần phản hồi: {"skip":true,"kind":"..."}.
Chữ thường dễ đọc, KHÔNG LaTeX. Công thức viết đơn giản (x + y <= 150).
Câu hỏi có "Trả lời: [đáp án của bạn]": chỉ ghi đáp án + giải thích ngắn vào "answer", KHÔNG chép lại mẫu.
Tóm tắt/thông tin: phản hồi ngắn 1-3 câu tiếng Việt vào "answer".
"kind": "question" (có câu hỏi/yêu cầu cần trả lời, KỂ CẢ khi đi kèm lời khen "đúng rồi") | "wrong" (bot báo sai/chưa đúng và hỏi lại) | "correct" (chỉ khen/báo đúng, KHÔNG có câu hỏi hay yêu cầu nào) | "end" (kết thúc bài/chào tạm biệt).
Chỉ correct/end mới trả {"skip":true,"kind":"..."}. Tin vừa khen vừa hỏi câu mới: trả lời câu mới với kind "question".`;

function buildPrompt(text, nImages, imageOnly, prevAnswer) {
  let head = SYSTEM_PROMPT;
  if (prevAnswer) head += `\nĐáp án bạn đã gửi trước đó: "${String(prevAnswer).slice(0, 150)}". Nếu tin này báo sai và hỏi lại, hãy xét kỹ và đưa đáp án KHÁC; nếu là câu mới thì bỏ qua dòng này.`;
  if (imageOnly) head += '\nTin chỉ có hình ảnh. Đọc đề trong hình rồi trả lời; nhiều câu thì trả lời lần lượt 1), 2)... Chữ thường, không LaTeX.';
  else if (nImages) head += `\nTin kèm ${nImages} hình ảnh: xem hình để trả lời.`;
  return `${head}\n\n--- NỘI DUNG ---\n${text}\n--- HẾT ---`;
}
function parseAIResponse(raw) {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''));
    if (p.skip === true) return { skip: true, kind: p.kind };
    if (p.answer) return p;
  } catch (e) { /* không phải JSON: coi cả chuỗi là đáp án */ }
  return { answer: raw.trim(), explanation: '' };
}
async function callAI(prompt, images, imageOnly) {
  const resp = await sendMsg({ type: 'ASK_AI', prompt, responseType: 'essay', images: images.map(i => i.dataUrl), imageOnly: !!imageOnly });
  if (!resp || !resp.ok) throw new Error((resp && resp.error) || 'AI response not ok');
  return resp.text || '';
}

// ==================== ĐIỀN & GỬI (native setter + input/change cho SPA) ====================
function safeFill(el, value) {
  if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter ? setter.call(el, value) : (el.value = value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  if (el.isContentEditable) {
    el.focus();
    document.execCommand('selectAll', false, null);
    document.execCommand('insertText', false, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  if (el.tagName.toLowerCase() === 'math-field') {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  return false;
}
function submitChatMessage(text) {
  const input = findChatInput();
  if (!input) { log('[CHAT] ❌ Không tìm thấy ô nhập chat khi nộp'); return false; }
  if (!safeFill(input, text)) { log('[CHAT] ❌ Điền ô chat thất bại'); return false; }
  log('[CHAT] ✍️ Đã điền');
  const btn = document.querySelector('button.w-send-btn, button[aria-label*="gửi" i]');
  if (btn && !btn.disabled) { btn.click(); log('[CHAT] 📨 Đã nộp'); return true; }
  log(`[CHAT] ❌ Nút gửi không khả dụng: ${btn ? btn.outerHTML.slice(0, 300) : 'không tìm thấy nút'}`);
  return false;
}

// ==================== CẤU HÌNH (đồng bộ từ storage) ====================
const cfg = { autoAnswerEnabled: false, autoCard: true, autoHint: false, autoCourse: false, maxLessons: 3, lessonsDone: 0, lessonEpoch: 0, autoSubjects: false, queue: [], current: '', currentAt: 0, chatAlive: 0, subject: '', picks: {} };
const CFG_DEFAULTS = { autoAnswerEnabled: false, autoCard: true, autoHint: false, autoCourse: false, maxLessons: 3, ednxLessonsDone: 0, ednxLessonEpoch: 0, autoSubjects: false, ednxQueue: [], ednxCurrent: '', ednxCurrentAt: 0, ednxChatAlive: 0, ednxSubject: '', ednxLessonPicks: {} };
function loadCfg(d) {
  const has = (k) => d[k] !== undefined;
  if (has('autoAnswerEnabled')) cfg.autoAnswerEnabled = !!d.autoAnswerEnabled;
  if (has('autoCard')) cfg.autoCard = !!d.autoCard;
  if (has('autoHint')) cfg.autoHint = !!d.autoHint;
  if (has('autoCourse')) cfg.autoCourse = !!d.autoCourse;
  if (has('maxLessons')) cfg.maxLessons = Math.max(1, Number(d.maxLessons) || 3);
  if (has('ednxLessonsDone')) cfg.lessonsDone = Number(d.ednxLessonsDone) || 0;
  if (has('ednxLessonEpoch')) cfg.lessonEpoch = Number(d.ednxLessonEpoch) || 0;
  if (has('autoSubjects')) cfg.autoSubjects = !!d.autoSubjects;
  if (has('ednxQueue')) cfg.queue = Array.isArray(d.ednxQueue) ? d.ednxQueue : [];
  if (has('ednxCurrent')) cfg.current = d.ednxCurrent || '';
  if (has('ednxCurrentAt')) cfg.currentAt = Number(d.ednxCurrentAt) || 0;
  if (has('ednxChatAlive')) cfg.chatAlive = Number(d.ednxChatAlive) || 0;
  if (has('ednxSubject')) cfg.subject = d.ednxSubject || '';
  if (has('ednxLessonPicks')) cfg.picks = (d.ednxLessonPicks && typeof d.ednxLessonPicks === 'object') ? d.ednxLessonPicks : {};
}
const turnCap = () => cfg.autoCourse ? COURSE_MAX_TURNS : MAX_CHAT_TURNS;

// ==================== MÁY TRẠNG THÁI CHAT ====================
// IDLE → WAIT_STABLE → ASKING → SUBMITTING → WAIT_NEW → IDLE / STOPPED
const S = { IDLE: 'IDLE', WAIT_STABLE: 'WAIT_STABLE', ASKING: 'ASKING', FILLING: 'FILLING', SUBMITTING: 'SUBMITTING', WAIT_NEW: 'WAIT_NEW', STOPPED: 'STOPPED' };
const chat = {
  state: S.IDLE, running: false, runId: 0, lastActivityAt: 0,
  turnCount: 0, errors: 0, wrongStreak: 0,
  answered: new Set(),       // hash tin đã trả lời / đã bỏ qua
  ignoreSig: null,           // chữ ký tin đã xử lý xong: không xử lý lại, không log lặp
  freshRow: false,           // tin là khối mới sau lúc nộp (bot hỏi lại sau khi sai): bỏ qua kiểm tra trùng
  lastAnswer: null,          // đáp án vừa gửi (để AI không lặp lại đáp án sai)
  stableSig: null, stableCount: 0, stableStart: 0,
  postRowCount: 0, postSig: null,   // mốc sau khi nộp
  pendingText: null, pendingHash: null, pendingIsNudge: false,
  nudgedSig: null, hintBusy: false, loggedNoMsg: false, loggedPending: false,
  observer: null, observed: null, pollTimer: null, waitTimer: null, nudgeTimer: null
};
let chatStopped = false; // chat dừng vì lỗi/đủ lượt/hết giờ: không tự bật lại tới khi người dùng bật lại

const alive = (runId) => runId === chat.runId && chat.running;
function setState(s) { chat.state = s; chat.lastActivityAt = Date.now(); }
function clearTimers() { clearTimeout(chat.pollTimer); clearTimeout(chat.waitTimer); clearTimeout(chat.nudgeTimer); }
function schedule(runId, delay = POLL_MS) {
  clearTimeout(chat.pollTimer);
  chat.pollTimer = setTimeout(() => { if (alive(runId)) tick(runId); }, delay);
}
function toIdle(runId, delay = IDLE_POLL_MS) { setState(S.IDLE); schedule(runId, delay); }
function beginStable(msg) {
  chat.stableSig = msgSig(msg); chat.stableCount = 1; chat.stableStart = Date.now();
  setState(S.WAIT_STABLE);
}
function resetTurnState() {
  clearTimers();
  Object.assign(chat, {
    turnCount: 0, errors: 0, wrongStreak: 0, answered: new Set(), ignoreSig: null, freshRow: false, lastAnswer: null,
    stableSig: null, stableCount: 0, stableStart: 0, postRowCount: 0, postSig: null,
    pendingText: null, pendingHash: null, pendingIsNudge: false, nudgedSig: null, hintBusy: false, loggedNoMsg: false, loggedPending: false
  });
}

function startChatMode() {
  if (chat.running || !getChat().container) return; // chỉ frame có ô chat + vùng tin
  resetTurnState();
  chat.running = true;
  chat.runId++;
  setState(S.IDLE);
  log(`[CHAT] ▶️ Bật chế độ Chat Auto Answer v${VERSION}`);
  startObserver();
  schedule(chat.runId, 500);
}
function stopChatMode(reason, opts = {}) {
  if (!chat.running) return;
  chat.runId++; // hủy mọi await đang chờ
  chat.running = false;
  setState(S.STOPPED);
  stopObserver();
  clearTimers();
  log(`[CHAT] ⏹️ Dừng Chat Mode: ${reason}`);
  if (opts.user || opts.lost) return; // người dùng tắt / khung chat đóng: không coi là lỗi
  chatStopped = true;
  // đang tự chạy mà chat dừng vì lỗi/đủ lượt: dừng luôn, không sang bài khác khi chưa trả lời xong
  if (cfg.autoCourse || cfg.autoSubjects) stopCourse('chat dừng: ' + reason, false);
}
function countError(runId, what) {
  chat.errors++;
  log(`[CHAT] ❌ ${what} (${chat.errors}/${MAX_ERRORS})`);
  if (chat.errors >= MAX_ERRORS) { stopChatMode(`${MAX_ERRORS} lỗi liên tiếp`); return; }
  toIdle(runId, 3000);
}

function stopObserver() { if (chat.observer) chat.observer.disconnect(); chat.observer = null; chat.observed = null; }
function startObserver() {
  stopObserver();
  const { container } = getChat();
  if (!container) return;
  log(`[CHAT] 👁️ Bắt đầu quan sát vùng tin nhắn (tag: ${container.tagName}, classes: ${container.className})`);
  chat.observer = new MutationObserver(() => {
    if (!chat.running) return;
    if (chat.state === S.IDLE) tick(chat.runId);                   // chỉ đánh thức vòng lặp
    else if (chat.state === S.WAIT_NEW) checkForNewBotMessage(container);
  });
  chat.observed = container;
  chat.observer.observe(container, { childList: true, subtree: true, characterData: true });
}

function tick(runId) {
  if (!alive(runId)) return;
  const { input, container } = getChat();
  if (!input || !container) { stopChatMode(input ? 'Không tìm thấy vùng tin nhắn' : 'Khung chat đã đóng', { lost: true }); return; }
  if (chat.observed !== container) startObserver(); // vùng tin bị render lại
  switch (chat.state) {
    case S.IDLE: return tickIdle(container, runId);
    case S.WAIT_STABLE: return tickWaitStable(container, runId);
    case S.FILLING: return tickFilling(runId);
    case S.SUBMITTING: return tickSubmitting(runId);
    case S.WAIT_NEW: checkForNewBotMessage(container); return schedule(runId, IDLE_POLL_MS);
    default: return; // ASKING: đang chờ AI
  }
}

function tickIdle(container, runId) {
  const msg = getLastValidBotMessage(container);
  if (!msg) {
    if (!chat.loggedNoMsg) { log('[CHAT] ⏳ Chưa thấy tin nhắn bot hợp lệ, chờ...'); chat.loggedNoMsg = true; }
    return schedule(runId, IDLE_POLL_MS);
  }
  chat.loggedNoMsg = false;
  const sig = msgSig(msg);
  if (sig === chat.ignoreSig) return schedule(runId, IDLE_POLL_MS); // đã xử lý: chờ im lặng
  chat.ignoreSig = null;
  clearTimeout(chat.nudgeTimer); // có tin mới: hủy "tiếp tục" đang chờ
  beginStable(msg);
  logBotMsg(msg);
  schedule(runId);
}

function tickWaitStable(container, runId) {
  const msg = getLastValidBotMessage(container);
  if (!msg) return toIdle(runId, POLL_MS);
  const sig = msgSig(msg);
  if (sig === chat.stableSig) chat.stableCount++;
  else { chat.stableSig = sig; chat.stableCount = 1; chat.stableStart = Date.now(); }

  if (msg.pending) { // hình đang tải / canvas chưa vẽ: chưa ổn định
    chat.stableCount = 1;
    if (!chat.loggedPending) { log('[CHAT] ⏳ Chờ hình tải xong / ổn định...'); chat.loggedPending = true; }
  } else chat.loggedPending = false;

  const need = /\[đáp án( của bạn)?\]/.test(msg.text) ? 1 : STABLE_CONFIRM;
  if (chat.stableCount >= need && !msg.pending) { setState(S.ASKING); askAI(container, msg, sig, runId); return; }
  if (Date.now() - chat.stableStart > STABLE_MAX_MS) {
    log(`[CHAT] ⏰ Hết ${STABLE_MAX_MS / 1000}s chờ ổn định, bỏ tin này`);
    chat.ignoreSig = sig; // không chờ lại đúng tin này mãi
    return toIdle(runId);
  }
  schedule(runId);
}

async function askAI(container, msg, sig, runId) {
  const hash = await sha256(msgHashInput(msg));
  if (!alive(runId)) return;
  const ignore = (why) => { if (why) log(why); chat.ignoreSig = sig; toIdle(runId); };

  if (!chat.freshRow && chat.answered.has(hash)) return ignore('[CHAT] ⏭️ Bỏ qua: đã trả lời trước đó');
  if (cfg.autoCourse && findClickable(RE_NEXT_LESSON, 40)) return ignore('[COURSE] 🏁 Thấy nút "Học bài tiếp theo": bài đã kết thúc, không gửi AI');

  const prevAns = chat.freshRow ? chat.lastAnswer : null;
  chat.freshRow = false;
  try {
    let images = [];
    if (msg.refs.length) {
      images = await collectImages(msg);
      if (!alive(runId)) return;
      if (!images.length) {
        if (msg.imageOnly) throw new Error('Không lấy được hình nào từ tin chỉ có hình');
        log('[CHAT] ⚠️ Không lấy được hình, gửi AI chỉ với chữ');
      }
    }
    const imageOnly = msg.imageOnly && images.length > 0;
    if (imageOnly) log(`[CHAT] 🖼️ Tin chỉ có hình (${images.length} hình)`);
    const prompt = buildPrompt(imageOnly ? `[Tin chỉ có ${images.length} hình ảnh #${images.map(i => i.id).join('-')}]` : msg.text, images.length, imageOnly, prevAns);
    log(`[CHAT] 📤 Gửi AI (${images.length} hình): ${prompt.slice(0, 500)}`);

    const raw = await callAI(prompt, images, imageOnly);
    if (!alive(runId)) return;

    // Bot còn đang viết tiếp trong lúc gọi AI: bỏ kết quả, chờ ổn định lại
    const now = getLastValidBotMessage(container);
    if (now && msgSig(now) !== sig) {
      log('[CHAT] 🔄 Nội dung thay đổi khi đang gọi AI, quay lại WAIT_STABLE');
      beginStable(now);
      return schedule(runId);
    }

    const res = parseAIResponse(raw);
    if (!res) throw new Error('Không phân tích được phản hồi AI');
    if (res.kind) {
      log(`[CHAT] 🏷️ Phân loại: ${res.kind}`);
      chat.wrongStreak = res.kind === 'wrong' ? chat.wrongStreak + 1 : 0;
    }
    if (res.skip || !(res.answer || '').trim()) {
      log(res.skip ? '[CHAT] ⏭️ AI bỏ qua' : '[CHAT] ⏭️ AI trả về rỗng, bỏ qua');
      chat.answered.add(hash);
      chat.ignoreSig = sig;
      chat.errors = 0;
      if (res.kind === 'correct') scheduleNudge(container, sig, hash, runId);
      return toIdle(runId);
    }
    log(`[CHAT] 🤖 AI trả: ${res.answer.slice(0, 200)}`);
    chat.pendingText = res.answer.trim();
    chat.pendingHash = hash;
    chat.pendingIsNudge = false;
    setState(S.FILLING);
    tick(runId);
  } catch (err) {
    if (alive(runId)) countError(runId, `Lỗi API: ${err.message}`);
  }
}

// Bot báo đúng nhưng không hỏi gì: chờ NUDGE_AFTER_MS, nếu vẫn không có tin mới thì gửi "tiếp tục" (1 lần/tin)
function scheduleNudge(container, sig, hash, runId) {
  if (chat.nudgedSig === sig) return;
  clearTimeout(chat.nudgeTimer);
  chat.nudgeTimer = setTimeout(() => {
    if (!alive(runId) || chat.state !== S.IDLE) return;
    const last = getLastValidBotMessage(container);
    if (!last || msgSig(last) !== sig) return; // bot đã gửi tin mới
    chat.nudgedSig = sig;
    log(`[CHAT] 👉 Bot báo đúng nhưng chưa hỏi tiếp sau ${NUDGE_AFTER_MS / 1000}s, gửi "tiếp tục"`);
    chat.pendingText = NUDGE_TEXT;
    chat.pendingHash = hash;
    chat.pendingIsNudge = true;
    setState(S.SUBMITTING);
    tick(runId);
  }, NUDGE_AFTER_MS);
}

function tickFilling(runId) {
  if (chat.hintBusy) return;
  // Thử nghiệm: sai từ 2 lần liên tiếp thì bấm "Gợi ý" rồi trả lại chế độ "Nộp câu trả lời"
  if (cfg.autoHint && chat.wrongStreak >= 2) {
    chat.wrongStreak = 0;
    const h = findClickable(RE_HINT, 30);
    if (h) {
      log('[HINT] 💡 Sai nhiều lần, bấm "Gợi ý". HTML: ' + h.outerHTML.slice(0, 300));
      chat.hintBusy = true;
      h.click();
      setTimeout(() => {
        const n = findClickable(RE_SUBMIT_MODE, 30);
        if (n) { n.click(); log('[HINT] ↩️ Trả lại chế độ "Nộp câu trả lời"'); }
        chat.hintBusy = false;
        if (alive(runId)) { setState(S.SUBMITTING); tick(runId); }
      }, 1800);
      return;
    }
    log('[HINT] ⚠️ Không thấy nút "Gợi ý", bỏ qua');
  }
  setState(S.SUBMITTING);
  tick(runId);
}

function tickSubmitting(runId) {
  const text = chat.pendingText;
  if (!text) return toIdle(runId);
  if (!submitChatMessage(text)) { // giữ đáp án, thử nộp lại (không hỏi AI lại)
    chat.errors++;
    log(`[CHAT] ❌ Nộp thất bại (${chat.errors}/${MAX_ERRORS})`);
    if (chat.errors >= MAX_ERRORS) return stopChatMode(`${MAX_ERRORS} lỗi liên tiếp`);
    return schedule(runId, 2000);
  }

  if (chat.pendingHash) chat.answered.add(chat.pendingHash); // chỉ thêm SAU KHI nộp thành công
  if (!chat.pendingIsNudge) chat.lastAnswer = text;
  chat.pendingText = null;
  chat.turnCount++;
  chat.errors = 0;
  log(`[CHAT] ✅ Lượt ${chat.turnCount}/${turnCap()} hoàn thành`);
  if (chat.turnCount >= turnCap()) { stopChatMode(`Đủ ${turnCap()} lượt/phiên`); return; }

  // Mốc sau khi nộp: chỉ tin xuất hiện SAU mốc mới là tin mới
  const { container } = getChat();
  if (container) {
    chat.postRowCount = getRows(container).length;
    const last = getLastValidBotMessage(container);
    chat.postSig = last ? msgSig(last) : null;
  }
  setState(S.WAIT_NEW);
  log('[CHAT] ⏳ Chờ tin mới (tối đa 60s)...');
  armWaitNewTimeout(runId);
  schedule(runId, IDLE_POLL_MS);
}

function armWaitNewTimeout(runId) {
  clearTimeout(chat.waitTimer);
  chat.waitTimer = setTimeout(() => {
    if (!alive(runId) || chat.state !== S.WAIT_NEW) return;
    if (cfg.autoCourse) { log('[CHAT] ⏳ Vẫn chờ tin mới (chế độ chạy nhiều bài, không dừng)'); return armWaitNewTimeout(runId); }
    const { container } = getChat();
    stopChatMode(`Hết 60s không thấy tin bot mới (số khối tin: ${container ? getRows(container).length : 0})`);
  }, WAIT_NEW_MS);
}

function checkForNewBotMessage(container) {
  const msg = getLastValidBotMessage(container);
  if (!msg || getRows(container).length <= chat.postRowCount) return;
  // Tin bot nằm sau các khối lúc nộp = tin mới thật, kể cả nội dung giống hệt (bot hỏi lại sau khi sai)
  const fresh = msg.rowIndex >= chat.postRowCount;
  const sig = msgSig(msg);
  if (!fresh && sig === chat.postSig) return;
  const runId = chat.runId;
  sha256(msgHashInput(msg)).then(hash => {
    if (!alive(runId) || chat.state !== S.WAIT_NEW) return;
    if (!fresh && chat.answered.has(hash)) return;
    clearTimeout(chat.waitTimer);
    chat.freshRow = fresh;
    log('[CHAT] 🆕 Phát hiện tin bot mới, chờ ổn định...');
    beginStable(msg);
    logBotMsg(msg);
    schedule(runId);
  });
}

function chatIdleFor(ms) {
  const quiet = !chat.running || [S.IDLE, S.WAIT_NEW, S.STOPPED].includes(chat.state);
  return quiet && Date.now() - chat.lastActivityAt >= ms;
}
// Sang bài mới: xóa trạng thái lượt; ignoreOld = tin cũ còn trên màn hình thì bỏ qua
function lessonReset(ignoreOld) {
  resetTurnState();
  if (!chat.running) return;
  chat.runId++; // hủy lượt đang dở của bài cũ (vd đang chờ AI)
  const { container } = getChat();
  const last = container ? getLastValidBotMessage(container) : null;
  chat.ignoreSig = (ignoreOld && last) ? msgSig(last) : null;
  toIdle(chat.runId);
}
const lessonSignal = (kind) => storageSet({ ednxLessonEpoch: Date.now(), ednxLessonKind: kind });

// ==================== ĐIỀU HƯỚNG: khung chọn, nút Bắt đầu, nhiều bài, nhiều môn ====================
let navBusyUntil = 0;
const navBusy = () => Date.now() < navBusyUntil;
const setBusy = (ms) => { navBusyUntil = Date.now() + ms; };

// --- Khung "Làm rõ ý định": chọn "Tiếp tục sang phần sau" rồi "Xác nhận lựa chọn"
let cardBusy = false, cardFails = 0, cardLoggedHtml = false;
const cardPresent = () => !!(findClickable(RE_CARD_OK, 40) && findClickable(RE_CARD_OPT, 60));
async function handleCard() {
  if (cardBusy) return true;
  if (!cardPresent()) { cardFails = 0; cardLoggedHtml = false; return false; }
  if (cardFails >= 5) {
    if (!cardLoggedHtml) {
      cardLoggedHtml = true;
      const ok = findClickable(RE_CARD_OK, 40);
      log('[CARD] ⚠️ Khung cứ hiện lại, dừng tự bấm. HTML: ' + (ok && ok.parentElement ? ok.parentElement.outerHTML.slice(0, 500) : '?'));
    }
    return false;
  }
  cardBusy = true;
  try {
    const opt = findClickable(RE_CARD_OPT, 60);
    if (!opt) return false;
    log('[CARD] 🧭 Thấy khung "Làm rõ ý định", chọn "Tiếp tục sang phần sau"');
    opt.click();
    const radio = opt.querySelector('input') || opt.closest('li,div')?.querySelector('input[type="radio"]');
    if (radio && !radio.checked) { try { radio.click(); } catch (e) {} }
    await sleep(700);
    const ok = findClickable(RE_CARD_OK, 40);
    if (!ok || isDisabledEl(ok)) { log('[CARD] ⚠️ Nút "Xác nhận lựa chọn" chưa bấm được, thử lại'); cardFails++; return true; }
    ok.click();
    log('[CARD] ✅ Đã bấm "Xác nhận lựa chọn"');
    await sleep(2500);
    if (cardPresent()) { cardFails++; log(`[CARD] ⚠️ Khung vẫn còn (${cardFails}/5)`); } else cardFails = 0;
  } finally { cardBusy = false; }
  return true;
}

// --- Nút "Bắt đầu học" / "Bắt đầu bài tập": bấm khi bật Auto Answer; cùng 1 nút cách nhau >= 15s
let lastStartEl = null, lastStartAt = 0;
function clickStartBtn() {
  if (navBusy()) return false;
  const btn = findClickable(RE_START, 40);
  if (!btn || isDisabledEl(btn)) return false;
  if (btn === lastStartEl && Date.now() - lastStartAt < 15000) return false;
  lastStartEl = btn; lastStartAt = Date.now();
  log(`[COURSE] ▶️ Bấm "${(btn.textContent || '').trim()}"`);
  btn.click();
  setBusy(4000);
  if (cfg.autoCourse) lessonSignal('start');
  return true;
}

// --- Nhiều bài
const triedLessons = new Set();
let lastPickAdvance = 0;
let lastEmptyWrite = 0, lastLoadClick = 0, lastNoLessonLog = 0;
function listLessonCards() {
  const c = Array.from(document.querySelectorAll('div,li,button,a')).filter(e => {
    const t = normalizeVN(e.textContent || '');
    return t.length <= 160 && /^\d{1,2}\s*bai\s*\d+/.test(t) && isVisible(e);
  });
  return c.filter(e => !c.some(o => o !== e && e.contains(o))).map(el => {
    const t = normalizeVN(el.textContent || '');
    const m = t.match(/(\d+)\s*\/\s*(\d+)\s*cau/);
    // Nhãn gọn: bỏ phần tiến độ "0/3 ..." đứng cuối, thêm khoảng trắng sau số thứ tự ("01Bài 1" -> "01 Bài 1")
    const label = (el.textContent || '').replace(/\s+/g, ' ').replace(/\s*\d+\s*\/\s*\d+.*$/, '').replace(/^(\d{1,2})(?=\D)/, '$1 ').trim().slice(0, 80);
    return { el, label, key: t.replace(/\s*\d+\s*\/\s*\d+\s*cau.*$/, '').slice(0, 60), done: m ? +m[1] : null, total: m ? +m[2] : null };
  });
}

// --- Chọn bài: danh sách bài của môn đang mở được lưu để popup hiện ô tick (ednxLessonLists, ednxSubject)
function currentSubject() {
  const m = (document.body ? (document.body.innerText || '') : '').match(/Subject:\s*([^\n\r]+)/i);
  return m ? m[1].trim().slice(0, 80) : '';
}
let lastLessonsJson = '';
function readLessons() {
  const cards = listLessonCards();
  if (!cards.length) return;
  const subject = currentSubject() || cfg.current || 'default';
  const list = cards.map(c => ({ key: c.key, label: c.label || c.key }));
  const j = JSON.stringify([subject, list]);
  if (j === lastLessonsJson) return;
  lastLessonsJson = j;
  storageGet({ ednxLessonLists: {} }, (d) => {
    const all = Object.assign({}, d.ednxLessonLists || {}, { [subject]: list });
    storageSet({ ednxLessonLists: all, ednxSubject: subject });
  });
  log(`[LESSON] 📋 Môn "${subject}": đọc được ${list.length} bài`);
}
// Danh sách khóa bài được tick của môn hiện tại; null = không tick bài nào (chạy tuần tự như cũ)
function pickedKeys(subject) {
  const p = cfg.picks[subject || cfg.subject];
  return Array.isArray(p) && p.length ? p : null;
}
function stopCourse(reason, finished) {
  setBusy(30000); // tránh bấm/đếm lặp trong lúc chờ F5
  if (cfg.autoSubjects && cfg.current && finished) return subjectDone(reason); // xong môn: sang môn kế
  log(`[COURSE] ⏹️ Dừng tự chạy: ${reason}`);
  storageSet({ autoCourse: false, autoSubjects: false, ednxCurrent: '' });
}
function courseTick() {
  if (navBusy() || (cfg.autoSubjects && !cfg.current)) return;
  if (chat.running && cfg.lessonEpoch && Date.now() - cfg.lessonEpoch > LESSON_MAX_MS) return stopCourse('một bài chạy quá 20 phút không chuyển bài', false);

  // Bài đã xong: bấm "Học bài tiếp theo" khi chat đã yên
  const next = findClickable(RE_NEXT_LESSON, 40);
  if (next && !isDisabledEl(next) && chatIdleFor(6000)) {
    if (pickedKeys()) {
      // Có tick bài: không bấm "Học bài tiếp theo" (bài kế có thể không được tick);
      // báo frame danh sách bài chọn bài tick kế tiếp (cùng cách với lúc chat trống)
      if (Date.now() - lastPickAdvance < 20000) return;
      lastPickAdvance = Date.now();
      cfg.lessonsDone++;
      log(`[COURSE] ⏭️ Xong bài ${cfg.lessonsDone}, chuyển sang bài tick kế tiếp`);
      storageSet({ ednxLessonsDone: cfg.lessonsDone, ednxEmptyAt: Date.now() });
      return;
    }
    cfg.lessonsDone++;
    storageSet({ ednxLessonsDone: cfg.lessonsDone });
    if (cfg.lessonsDone >= cfg.maxLessons) return stopCourse(`đã xong ${cfg.lessonsDone} bài (đủ số bài tối đa)`, true);
    log(`[COURSE] ⏭️ Xong bài ${cfg.lessonsDone}/${cfg.maxLessons}, bấm "Học bài tiếp theo"`);
    next.click();
    setBusy(5000);
    storageSet({ ednxLessonEpoch: Date.now(), ednxLessonKind: 'next' });
    return;
  }

  const hasChat = !!findChatInput();
  // Chat đang trống ("Vui lòng chọn bài học"): báo cho frame có danh sách bài
  if (Date.now() - lastEmptyWrite > 3000 && /vui long chon bai hoc/.test(bodyText())) {
    lastEmptyWrite = Date.now();
    storageSet({ ednxEmptyAt: Date.now() });
  }

  const cards = listLessonCards();
  if (!cards.length) {
    const reload = findClickable(RE_LOAD_LESSONS, 30);
    if (reload && Date.now() - lastLoadClick > 15000) {
      lastLoadClick = Date.now();
      log('[COURSE] 📚 Bấm "Load lessons"');
      reload.click();
      setBusy(5000);
    } else if (!reload && hasChat && Date.now() - lastNoLessonLog > 30000) {
      // chỉ frame có ô chat mới báo (trang My Courses không có thẻ bài là bình thường)
      lastNoLessonLog = Date.now();
      log('[COURSE] ⚠️ Chưa đọc được danh sách bài (chưa có thẻ "Bài N" và không thấy nút Load lessons)');
    }
    return;
  }
  storageGet({ ednxEmptyAt: 0 }, (d) => {
    if (!cfg.autoCourse || navBusy()) return;
    if (Date.now() - (d.ednxEmptyAt || 0) > 6000) return; // chat không trống: không đụng bài đang mở
    const picks = pickedKeys(currentSubject() || cfg.subject);
    if (!picks && cfg.lessonsDone >= cfg.maxLessons) return stopCourse(`đủ ${cfg.maxLessons} bài`, true);
    const todo = cards.find(c => !triedLessons.has(c.key) && (!picks || picks.includes(c.key)) && (c.done === null || c.done < c.total));
    if (!todo) return stopCourse(picks ? 'đã làm hết các bài đã tick' : 'không còn bài chưa làm', true);
    triedLessons.add(todo.key);
    log(`[COURSE] 📖 Chọn bài: ${todo.key}${todo.total ? ` (${todo.done}/${todo.total})` : ''}`);
    todo.el.click();
    setBusy(5000);
    storageSet({ ednxLessonEpoch: Date.now(), ednxLessonKind: 'select', ednxEmptyAt: 0 });
  });
}

// --- Nhiều môn: đọc danh sách môn từ My Courses, mở từng môn đã tick
let lastCoursesJson = '';
const courseCards = () => Array.from(document.querySelectorAll('.cl-card'));
const cardCode = (c) => ((c.querySelector('.cl-card__code') || {}).textContent || '').trim();
function readCourses() {
  const cards = courseCards();
  if (!cards.length) return;
  const list = cards.map(c => ({ code: cardCode(c), title: ((c.querySelector('.cl-card__title') || {}).textContent || '').trim() })).filter(x => x.code);
  const j = JSON.stringify(list);
  if (j === lastCoursesJson) return;
  lastCoursesJson = j;
  storageSet({ ednxCourses: list });
  log(`[SUBJ] 📚 Đọc được ${list.length} môn: ${list.map(x => x.code).join(', ')}`);
}
function subjectDone(reason) {
  if (!cfg.current) return;
  log(`[SUBJ] ✅ Xong môn ${cfg.current} (${reason}). F5 về My Courses...`);
  cfg.queue = cfg.queue.filter(c => c !== cfg.current);
  cfg.current = '';
  setBusy(30000);
  storageSet({ ednxQueue: cfg.queue, ednxCurrent: '' }, () => {
    setTimeout(() => { try { (window.top || window).location.reload(); } catch (e) { location.reload(); } }, 1500);
  });
}
function subjectTick() {
  if (navBusy()) return;
  const cards = courseCards();
  if (!cards.length || findChatInput()) return; // không ở My Courses, hoặc khung chat đang mở ở frame này
  if (cfg.current) {
    // Môn "đang chạy" mà không frame nào có ô chat quá lâu (F5 tay, đóng chat...): mở lại môn đó
    if (Date.now() - Math.max(cfg.chatAlive, cfg.currentAt) < SUBJECT_REOPEN_MS) return;
    log(`[SUBJ] 🔁 Môn ${cfg.current} không còn khung chat, mở lại`);
    cfg.current = '';
  }
  if (!cfg.queue.length) { log('[SUBJ] 🏁 Hết các môn đã tick'); return stopCourse('đã làm hết các môn đã tick', false); }
  const code = cfg.queue[0];
  const btn = cards.find(c => cardCode(c) === code)?.querySelector('button.cl-card__chat-btn');
  if (!btn) {
    log(`[SUBJ] ⚠️ Không thấy nút mở chat của môn ${code}, bỏ qua môn này`);
    cfg.queue = cfg.queue.slice(1);
    return storageSet({ ednxQueue: cfg.queue });
  }
  log(`[SUBJ] 🎓 Mở môn ${code} (còn ${cfg.queue.length} môn trong hàng chờ)`);
  cfg.current = code; cfg.currentAt = Date.now();
  setBusy(8000);
  triedLessons.clear();
  chatStopped = false;
  storageSet({ ednxCurrent: code, ednxCurrentAt: cfg.currentAt, autoCourse: true, ednxLessonsDone: 0, ednxLessonEpoch: Date.now(), ednxLessonKind: 'select' });
  btn.click();
}

// --- Vòng điều hướng (mọi frame, 1.5s/lần)
let lastAliveWrite = 0;
async function navTick() {
  if (!chromeOk()) return;
  readCourses();
  readLessons();
  if (!cfg.autoAnswerEnabled) return;
  const hasChat = !!findChatInput();
  if (hasChat && Date.now() - lastAliveWrite > CHAT_ALIVE_EVERY_MS) { lastAliveWrite = Date.now(); storageSet({ ednxChatAlive: lastAliveWrite }); }
  if (hasChat && !chat.running && !chatStopped) startChatMode(); // khung chat mở ra sau (F5, mở môn, đóng/mở lại)
  if (clickStartBtn()) return;
  if (cfg.autoSubjects) subjectTick();
  if (cfg.autoCard && await handleCard()) return;
  if (cfg.autoCourse) courseTick();
}

// ==================== STORAGE / KHỞI ĐỘNG / TIN NHẮN TỪ POPUP ====================
if (chromeOk()) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const d = {};
    for (const k in changes) d[k] = changes[k].newValue;
    loadCfg(d);
    if (changes.ednxLessonEpoch) lessonReset(d.ednxLessonKind === 'next');
    if (d.autoCourse || d.autoSubjects || d.autoAnswerEnabled) { triedLessons.clear(); chatStopped = false; }
    if (changes.autoAnswerEnabled) d.autoAnswerEnabled ? startChatMode() : stopChatMode('Người dùng tắt toggle', { user: true });
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type !== 'GET_STATUS' && msg.type !== 'DUMP_DOM') return false;
    // Popup gửi tới mọi frame, frame trả lời trước thắng: frame có ô chat trả lời ngay,
    // frame trên cùng trả lời trễ (dự phòng), frame con khác không trả lời.
    const hasChat = !!findChatInput();
    if (!hasChat && !IS_TOP) return false;
    const reply = () => {
      if (msg.type === 'GET_STATUS') return sendResponse({ version: VERSION, running: chat.running, state: chat.state, turns: chat.turnCount, url: location.href });
      const dump = buildDump();
      log(`[DUMP] ${JSON.stringify(dump)}`);
      sendResponse(dump);
    };
    hasChat ? reply() : setTimeout(reply, 400);
    return true;
  });
}

function buildDump() {
  const { input, container } = getChat();
  const rows = getRows(container);
  const last = container ? getLastValidBotMessage(container) : null;
  return {
    url: location.href, top: IS_TOP, hasInput: !!input, inputPlaceholder: input?.placeholder,
    hasContainer: !!container, containerClasses: container?.className, rowCount: rows.length,
    state: chat.state, running: chat.running, chatStopped,
    courseCards: courseCards().length, lessonCards: listLessonCards().length,
    cfg: { autoCourse: cfg.autoCourse, autoSubjects: cfg.autoSubjects, current: cfg.current, queue: cfg.queue, lessonsDone: cfg.lessonsDone, maxLessons: cfg.maxLessons },
    validBotPreview: last ? describeMsg(last).slice(0, 120) : '',
    lastRows: rows.slice(-8).map(r => {
      const t = getCleanBotText(r);
      const b = r.querySelector('.message-intent-badge, [class*="intent-badge"]');
      return {
        cls: String(r.className).slice(0, 30), student: isStudentRow(r), badge: b ? (b.textContent || '').trim().slice(0, 30) : null,
        len: t.length, valid: isValidBotText(t), imgs: getImageRefs(r).map(x => x.type + (x.pending ? '!' : '')).join(','), text: t.slice(0, 50)
      };
    })
  };
}

if (IS_TOP) log(`[INIT] EduNext Auto v${VERSION} loaded`);
storageGet(CFG_DEFAULTS, (d) => {
  loadCfg(d);
  setInterval(navTick, 1500);
  if (d.autoAnswerEnabled) setTimeout(startChatMode, 1000); // chỉ chạy nếu frame này có ô chat
});
})();
