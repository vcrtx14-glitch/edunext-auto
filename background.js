// EduNext Auto - background.js v2.4.1
// v1.9.0: nhận hình (images) gửi kèm cho Gemini; FETCH_IMAGE (tải hình qua background); CAPTURE_TAB (chụp tab);
//         imageOnly -> maxOutputTokens 800.
// v1.5.4: thinkingConfig inside generationConfig; mọi lỗi 400 chung chung tự thử lại bỏ thinkingConfig, rồi bỏ responseMimeType.

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'ASK_AI') {
    handleAIRequest(msg)
      .then(text => sendResponse({ ok: true, text }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true; // async response
  }

  // Tải hình qua background (khi fetch trong trang bị CORS chặn)
  if (msg.type === 'FETCH_IMAGE') {
    fetchImageAsDataUrl(msg.url)
      .then(dataUrl => sendResponse({ ok: true, dataUrl }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  // Chụp phần đang hiển thị của tab (dự phòng cuối cùng cho tin có hình)
  if (msg.type === 'CAPTURE_TAB') {
    const winId = sender && sender.tab ? sender.tab.windowId : null;
    const args = winId !== null && winId !== undefined
      ? [winId, { format: 'png' }]
      : [{ format: 'png' }];
    chrome.tabs.captureVisibleTab(...args)
      .then(dataUrl => sendResponse({ ok: true, dataUrl }))
      .catch(err => {
        console.error('captureVisibleTab error:', err);
        sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
      });
    return true;
  }

  return false;
});

const MAX_FETCH_IMAGE_BYTES = 15 * 1024 * 1024;

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

async function fetchImageAsDataUrl(url) {
  if (!/^https?:\/\//i.test(url || '')) throw new Error('URL hình không hợp lệ');
  const resp = await fetch(url, { credentials: 'include' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const type = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!type.startsWith('image/')) throw new Error('Không phải hình ảnh');
  const buf = await resp.arrayBuffer();
  if (buf.byteLength > MAX_FETCH_IMAGE_BYTES) throw new Error('Hình quá lớn');
  return `data:${type};base64,${arrayBufferToBase64(buf)}`;
}

// Tách data URL -> { mime, b64 }
function parseDataUrl(d) {
  const m = /^data:([^;,]+);base64,([\s\S]*)$/i.exec(d || '');
  return m ? { mime: m[1], b64: m[2] } : null;
}

async function handleAIRequest(msg) {
  const config = await chrome.storage.local.get({
    geminiKey: '',
    geminiModel: 'gemini-3.5-flash-lite'
  });
  // Model cũ đã lưu (2.5) tự chuyển sang 3.5
  config.geminiModel = (config.geminiModel || '').trim().replace(/^gemini-2\.5-/, 'gemini-3.5-') || 'gemini-3.5-flash-lite';

  const images = Array.isArray(msg.images) ? msg.images.filter(Boolean) : [];
  const imageOnly = !!msg.imageOnly;
  return callGemini(config, msg.prompt, { thinking: true, json: true, retried429: false, images, imageOnly });
}

async function callGemini(config, prompt, opts) {
  // opts: { thinking, json, retried429, images, imageOnly } - tự hạ cấp tham số khi Gemini báo 400 chung chung
  opts = Object.assign({ thinking: true, json: true, retried429: false, images: [], imageOnly: false }, opts || {});
  if (!config.geminiKey) throw new Error('Thiếu Gemini API Key');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.geminiModel}:generateContent`;

  // Tin chỉ có hình: cần chỗ trả lời nhiều câu -> 800 (khi không thinking đã là 1024)
  const genConfig = { maxOutputTokens: opts.thinking ? (opts.imageOnly ? 800 : 400) : 1024 };
  if (opts.json) genConfig.responseMimeType = 'application/json';
  if (opts.thinking) genConfig.thinkingConfig = { thinkingBudget: 0 };

  const reqParts = [{ text: prompt }];
  for (const img of (opts.images || [])) {
    const pd = parseDataUrl(img);
    if (pd) reqParts.push({ inlineData: { mimeType: pd.mime, data: pd.b64 } });
  }

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.geminiKey
      },
      body: JSON.stringify({
        contents: [{ parts: reqParts }],
        generationConfig: genConfig
      })
    });
  } catch(e) {
    throw new Error(`Gemini fetch error: ${e.message}`);
  }

  // Retry 429 only once
  if (res.status === 429 && !opts.retried429) {
    await new Promise(r => setTimeout(r, 2000));
    return callGemini(config, prompt, Object.assign({}, opts, { retried429: true }));
  }

  // 400 chung chung (vd "Request contains an invalid argument"): thử bỏ thinkingConfig, rồi bỏ responseMimeType
  if (res.status === 400) {
    if (opts.thinking) return callGemini(config, prompt, Object.assign({}, opts, { thinking: false }));
    if (opts.json) return callGemini(config, prompt, Object.assign({}, opts, { json: false }));
  }

  if (!res.ok) {
    let errBody = '';
    try { errBody = await res.text(); } catch(e) {}
    if (res.status === 404) throw new Error(`Gemini 404: model không tồn tại: ${config.geminiModel}`);
    throw new Error(`Gemini HTTP ${res.status} (model ${config.geminiModel}): ${errBody.slice(0, 200)}`);
  }

  let data;
  try {
    data = await res.json();
  } catch(e) {
    throw new Error('Gemini JSON parse error');
  }

  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map(x => x.text || '').join('').trim();
  if (!text) throw new Error('Gemini trả về rỗng');
  return text;
}
