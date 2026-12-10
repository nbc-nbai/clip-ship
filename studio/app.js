// clip-ship Studio — word-by-word captions, hook cards, B-roll, emojis, zooms, end cards.
// Everything runs in the browser: Whisper (transformers.js) + Canvas + MediaRecorder.
import { pipeline, env } from './vendor/transformers.min.js';
env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL('./vendor/', import.meta.url).href;

const W = 1080, H = 1920, FPS = 30, HOOK_SECS = 4, END_SECS = 3;
const $ = (id) => document.getElementById(id);
const escH = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- brand presets ----------
const DEFAULT_PRESETS = {
  'My Brand': { name: 'YOUR BRAND', tag: '', phone: '', site: 'yourbrand.com',
    cta: 'LEARN MORE', color: '#FF7A1A',
    fix: '' },
};
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
let presets = { ...DEFAULT_PRESETS, ...load('clipship.presets', {}) };
const brandFields = { name: 'bName', tag: 'bTag', phone: 'bPhone', site: 'bSite', cta: 'bCta', color: 'bColor', fix: 'bFix',
  capTheme: 'capTheme', capColor: 'capColor', hiColor: 'hiColor', capPos: 'capPos', capWords: 'capWords', capUpper: 'capUpper',
  hookTheme: 'hookTheme', endTheme: 'endTheme', size: 'optSize' };
const STYLE_DEFAULTS = { capTheme: 'bold', capColor: '#ffffff', capPos: '0.70', capWords: '3', capUpper: true, hookTheme: 'white', endTheme: 'dark', size: '92' };
const getVal = (id) => $(id).type === 'checkbox' ? $(id).checked : $(id).value;
const setVal = (id, v) => { if ($(id).type === 'checkbox') $(id).checked = !!v; else $(id).value = v; };

function fillPresetSelect(sel) {
  $('preset').innerHTML = Object.keys(presets).map(n => `<option>${escH(n)}</option>`).join('') + '<option value="__new">+ New brand…</option>';
  $('preset').value = sel;
}
function applyPreset(n) {
  const p = presets[n]; if (!p) return;
  const full = { ...STYLE_DEFAULTS, hiColor: p.color, ...p };
  for (const [k, id] of Object.entries(brandFields)) setVal(id, full[k] ?? '');
  document.documentElement.style.setProperty('--accent', p.color);
  save('clipship.lastPreset', n);
}
function readBrand() {
  const b = {}; for (const [k, id] of Object.entries(brandFields)) b[k] = getVal(id); return b;
}
const startPreset = presets[load('clipship.lastPreset', 'My Brand')] ? load('clipship.lastPreset', 'My Brand') : 'My Brand';
fillPresetSelect(startPreset); applyPreset(startPreset);
$('preset').onchange = () => {
  if ($('preset').value === '__new') {
    const n = prompt('Brand name for this preset?'); if (!n) { $('preset').value = startPreset; return; }
    presets[n] = { ...readBrand(), name: n.toUpperCase() }; save('clipship.presets', presets); fillPresetSelect(n);
  }
  applyPreset($('preset').value);
};
$('savePreset').onclick = () => { presets[$('preset').value] = readBrand(); save('clipship.presets', presets); $('savePreset').textContent = 'Saved ✔'; setTimeout(() => $('savePreset').textContent = 'Save brand & style', 1400); };
$('bColor').oninput = () => document.documentElement.style.setProperty('--accent', $('bColor').value);

// ---------- B-roll ----------
const STOP = new Set('the and for with from this that your our you are was were has have had its new used custom build built job site shop room door window cut inside small big jpg jpeg png webp img image photo copy final'.split(' '));
let broll = []; // {img, tags:Set, name}
$('brollIn').onchange = async (e) => {
  for (const f of e.target.files) {
    const img = new Image(); img.src = URL.createObjectURL(f); await img.decode().catch(() => {});
    const tags = new Set(f.name.toLowerCase().replace(/\.[a-z0-9]+$/, '').split(/[^a-z0-9]+/).filter(t => t.length > 2 && !STOP.has(t) && !/^\d+$/.test(t)));
    broll.push({ img, tags, name: f.name });
  }
  $('brollList').innerHTML = broll.map(b => `<img src="${b.img.src}" title="${escH(b.name + ': ' + [...b.tags].join(', '))}">`).join('');
};

// ---------- emoji keywords ----------
const EMO = { nasa:'🚀',rocket:'🚀',barge:'🚢',boat:'🚢',crane:'🏗️',craned:'🏗️',weld:'🔥',welding:'🔥',fire:'🔥',firework:'🎆',fireworks:'🎆',
  price:'💲',expensive:'💰',cheap:'💲',call:'📞',phone:'📞',office:'🏢',storage:'📦',delivery:'🚚',deliver:'🚚',truck:'🚚',christmas:'🎄',
  holiday:'🎄',reinforced:'💪',strong:'💪',beautiful:'😍',cool:'😎',bar:'🍹',drink:'🍹',today:'⏰',fast:'⚡',certified:'✅',dnv:'✅',
  safe:'✅',electric:'⚡',wired:'⚡',cold:'❄️',hot:'🔥',home:'🏡',house:'🏡',pool:'🏊',luxury:'✨',wow:'🤯' };
const norm = (w) => w.toLowerCase().replace(/[^a-z0-9'-]/g, '');

// ---------- speech to text ----------
let asr = null, asrModel = null;
async function getASR() {
  const m = $('model').value;
  if (asr && asrModel === m) return asr;
  $('modelStatus').textContent = 'Loading speech model…';
  const progress = (p) => { if (p.status === 'progress' && p.total) $('modelStatus').textContent = `Downloading model ${Math.round(p.loaded / p.total * 100)}% (${p.file})`; };
  let device = 'wasm';
  try { if (navigator.gpu && await navigator.gpu.requestAdapter()) device = 'webgpu'; } catch {}
  asr = await pipeline('automatic-speech-recognition', m, { device, dtype: device === 'webgpu' ? 'fp32' : 'q8', progress_callback: progress });
  asrModel = m; $('modelStatus').textContent = `Model ready (${device === 'webgpu' ? 'GPU' : 'CPU'}).`;
  return asr;
}
async function decodeAudio16k(file) {
  const buf = await file.arrayBuffer();
  const ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 16000, 16000);
  const ab = await ctx.decodeAudioData(buf.slice(0));
  // resample to 16k mono
  const off = new OfflineAudioContext(1, Math.ceil(ab.duration * 16000), 16000);
  const src = off.createBufferSource(); src.buffer = ab; src.connect(off.destination); src.start();
  const r = await off.startRendering(); return r.getChannelData(0);
}
function applyFixes(words, fixText) {
  const pairs = fixText.split('\n').map(l => l.split('=')).filter(p => p.length === 2 && p[0].trim()).map(([a, b]) => [a.trim(), b.trim()]);
  const out = [];
  for (const w of words) {
    let t = w.text;
    for (const [a, b] of pairs) if (!a.includes(' ')) t = t.replace(new RegExp(`^${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'), b);
    const prev = out[out.length - 1];
    let merged = false;
    if (prev) for (const [a, b] of pairs) if (a.includes(' ')) {
      const [p1, p2] = a.toLowerCase().split(/\s+/);
      if (norm(prev.text) === p1 && norm(t).startsWith(p2)) { prev.text = b + (/[.,!?]$/.test(t) ? t.slice(-1) : ''); prev.end = w.end; merged = true; break; }
    }
    if (!merged) out.push({ ...w, text: t });
  }
  return out;
}
async function transcribe(item, setStatus) {
  const pipe = await getASR();
  setStatus('Listening for speech…');
  const audio = await decodeAudio16k(item.file);
  const res = await pipe(audio, { return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5 });
  const words = (res.chunks || []).map(c => ({ text: c.text.trim(), start: c.timestamp[0], end: c.timestamp[1] ?? c.timestamp[0] + 0.3 })).filter(w => w.text);
  return applyFixes(words, $('bFix').value);
}

// ---------- planning (B-roll, emojis, zooms, caption chunks) ----------
function plan(words, D, opts) {
  const endLim = D - END_SECS - 0.5, plan = { broll: [], emoji: [], zooms: [] }, used = new Set();
  for (const w of words) {
    const k = norm(w.text); if (!k || w.start < HOOK_SECS || w.start > endLim) continue;
    if (opts.emoji && EMO[k] && plan.emoji.length < 5 && (!plan.emoji.length || w.start - plan.emoji.at(-1).t >= 3)) { plan.emoji.push({ t: w.start, ch: EMO[k] }); plan.zooms.push(w.start); }
    if (plan.broll.length < 3 && (!plan.broll.length || w.start - plan.broll.at(-1).t >= 6) && w.start + 1.8 < endLim) {
      const b = broll.find(b => !used.has(b) && b.tags.has(k)); if (b) { used.add(b); plan.broll.push({ t: w.start, b }); }
    }
  }
  for (const w of words) if (/\d/.test(w.text) && w.start > HOOK_SECS && w.start < endLim && plan.zooms.every(z => Math.abs(z - w.start) > 1.5)) plan.zooms.push(w.start);
  if (!opts.zoom) plan.zooms = []; plan.zooms = plan.zooms.sort((a, b) => a - b).slice(0, 8);
  // caption chunks (≤3 words, break on punctuation / pause)
  const chunks = []; let cur = [];
  words.forEach((w, i) => { cur.push(w); const n = words[i + 1];
    if (cur.length >= (opts.words||3) || /[.,!?]$/.test(w.text) || (n && n.start - w.end > 0.6) || !n) { chunks.push(cur); cur = []; } });
  plan.chunks = chunks;
  return plan;
}

// ---------- drawing ----------
const ease = (x) => 1 - Math.pow(1 - x, 3);
function wrapHook(text) {
  if (/[|\n]/.test(text)) return text.split(/[|\n]/).map(l => l.trim().toUpperCase()).filter(Boolean).slice(0, 4);
  const raw = [text];
  const lines = [];
  for (const r of raw) { let line = ''; for (const word of r.trim().toUpperCase().split(/\s+/)) {
    if ((line + ' ' + word).trim().length > 22 && line) { lines.push(line); line = word; } else line = (line + ' ' + word).trim(); }
    if (line) lines.push(line); }
  return lines.slice(0, 4);
}
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
function drawHook(c, lines, t, accent, theme = 'white') {
  if (!lines.length || t > HOOK_SECS) return;
  const a = Math.min(1, t / 0.25, (HOOK_SECS - t) / 0.3); c.save(); c.globalAlpha = Math.max(0, a);
  const plain = theme === 'plain';
  let size = plain ? 96 : 69; const fam = plain ? 'Anton' : 'Montserrat', wt = plain ? '' : '800 ';
  c.font = `${wt}${size}px ${fam}`;
  while (Math.max(...lines.map(l => c.measureText(l).width)) > W - 140 && size > 44) { size -= 3; c.font = `${wt}${size}px ${fam}`; }
  const lh = size * (plain ? 1.12 : 1.26), pad = 33, tw = Math.max(...lines.map(l => c.measureText(l).width));
  const bw = tw + pad * 2, bh = lh * lines.length + pad * 2 - 8, x = (W - bw) / 2, y = 255 - (1 - ease(Math.min(1, t / 0.35))) * 40;
  const bg = { white: '#fff', dark: '#111', accent: accent }[theme], fg = { white: '#111', dark: '#fff', accent: '#111' }[theme];
  c.textAlign = 'center'; c.textBaseline = 'top';
  if (plain) {
    c.lineJoin = 'round'; c.lineWidth = size * 0.14; c.strokeStyle = '#000'; c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 16; c.shadowOffsetY = 8;
    lines.forEach((l, i) => { c.strokeText(l, W / 2, y + i * lh); });
    c.shadowColor = 'transparent';
    lines.forEach((l, i) => { c.fillStyle = i === lines.length - 1 ? accent : '#fff'; c.fillText(l, W / 2, y + i * lh); });
  } else {
    c.fillStyle = 'rgba(0,0,0,.42)'; roundRect(c, x + 9, y + 12, bw, bh, 33); c.fill();
    c.fillStyle = bg; roundRect(c, x, y, bw, bh, 33); c.fill();
    if (theme !== 'accent') { c.fillStyle = accent; roundRect(c, x, y + bh - 15, bw, 15, 9); c.fill(); }
    c.fillStyle = fg; lines.forEach((l, i) => c.fillText(l, W / 2, y + pad + i * lh));
  }
  c.restore();
}
function drawCaptions(c, chunks, t, st) {
  const idx = chunks.findIndex((ch, k) => t >= ch[0].start && t < Math.min(chunks[k + 1]?.[0].start ?? Infinity, ch.at(-1).end + 0.25));
  if (idx < 0) return; const ch = chunks[idx];
  let active = ch.findIndex((w, i) => t >= w.start && t < (ch[i + 1]?.start ?? Infinity)); if (active < 0) active = 0;
  const theme = st.capTheme, size = +st.size, hi = st.hiColor, col = st.capColor;
  const words = ch.map(w => { const x = w.text.replace(/[.,!?]$/, ''); return st.capUpper ? x.toUpperCase() : x; });
  const fam = theme === 'minimal' ? `800 ${'%'}px Montserrat` : `${'%'}px Anton`;
  const sz = (i) => (theme === 'bold' || theme === 'neon') && i === active ? Math.round(size * 1.12) : (theme === 'minimal' ? Math.round(size * 0.72) : size);
  c.save(); c.textBaseline = 'alphabetic'; c.lineJoin = 'round'; c.textAlign = 'left';
  const widths = words.map((w, i) => { c.font = fam.replace('%', sz(i)); return c.measureText(w).width; });
  const space = size * 0.28, total = widths.reduce((a, b) => a + b, 0) + space * (words.length - 1);
  const scale = Math.min(1, (W - 110) / total), y = H * +st.capPos;
  let x = W / 2 - total * scale / 2;
  if (theme === 'boxed') { const ph = size * 1.25 * scale; c.fillStyle = 'rgba(0,0,0,.72)'; roundRect(c, x - 30, y - ph * 0.82, total * scale + 60, ph, 22); c.fill(); }
  words.forEach((w, i) => {
    const fs = Math.round(sz(i) * scale); c.font = fam.replace('%', fs); const ww = widths[i] * scale, on = i === active;
    if (theme === 'karaoke' && on) { c.fillStyle = hi; roundRect(c, x - 14, y - fs * 0.9, ww + 28, fs * 1.12, 16); c.fill(); }
    if (theme === 'bold' || theme === 'karaoke') {
      c.lineWidth = size * 0.16 * scale; c.strokeStyle = '#000'; c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowOffsetY = 6; c.shadowBlur = 10;
      if (!(theme === 'karaoke' && on)) c.strokeText(w, x, y); c.shadowColor = 'transparent';
      c.fillStyle = theme === 'karaoke' ? (on ? '#111' : col) : (on ? hi : col);
      c.fillText(w, x, y);
    } else if (theme === 'neon') {
      c.lineWidth = size * 0.09 * scale; c.strokeStyle = 'rgba(0,0,0,.85)'; c.strokeText(w, x, y);
      c.shadowColor = on ? hi : 'rgba(0,0,0,.7)'; c.shadowBlur = on ? 30 : 10; c.fillStyle = on ? '#fff' : col;
      c.fillText(w, x, y); if (on) { c.shadowBlur = 60; c.fillText(w, x, y); } c.shadowColor = 'transparent';
    } else { // boxed / minimal
      if (theme === 'minimal') { c.shadowColor = 'rgba(0,0,0,.7)'; c.shadowBlur = 14; c.shadowOffsetY = 4; }
      c.fillStyle = on ? hi : col; c.fillText(w, x, y); c.shadowColor = 'transparent';
    }
    x += ww + space * scale;
  });
  c.restore();
}
function drawEmoji(c, p, t) {
  const e = p.emoji.find(e => t >= e.t && t < e.t + 1.3); if (!e) return;
  const k = (t - e.t), s = k < 0.15 ? ease(k / 0.15) * 1.15 : 1, a = Math.min(1, (1.3 - k) / 0.2);
  c.save(); c.globalAlpha = a; c.font = `${Math.round(170 * s)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(e.ch, W / 2, H * 0.56); c.restore();
}
function coverDraw(c, src, sw, sh, zoom = 1) {
  const s = Math.max(W / sw, H / sh) * zoom, dw = sw * s, dh = sh * s;
  c.drawImage(src, (W - dw) / 2, (H - dh) / 2, dw, dh);
}
function drawBroll(c, p, t) {
  const r = p.broll.find(r => t >= r.t && t < r.t + 1.8); if (!r) return;
  const k = t - r.t, a = Math.min(1, k / 0.15, (1.8 - k) / 0.2);
  c.save(); c.globalAlpha = a; coverDraw(c, r.b.img, r.b.img.naturalWidth, r.b.img.naturalHeight, 1 + k * 0.045); c.restore();
}
function drawEnd(c, t, D, brand) {
  const s = D - END_SECS; if (t < s) return;
  const th = brand.endTheme || 'dark', acc = brand.color;
  const bg = { dark: 'rgba(10,10,10,.95)', light: 'rgba(250,250,248,.97)', accent: acc }[th];
  const fg = th === 'light' ? '#111' : (th === 'accent' ? '#111' : '#fff'), sub = th === 'dark' ? acc : (th === 'light' ? acc : '#111');
  const btnBg = th === 'accent' ? '#111' : acc, btnFg = th === 'accent' ? acc : '#111', site = th === 'dark' ? '#c8c8c8' : '#333';
  const a = Math.min(1, (t - s) / 0.4); c.save(); c.globalAlpha = a;
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
  c.textAlign = 'center'; c.textBaseline = 'top';
  let size = 138; c.font = `900 ${size}px Montserrat`; while (c.measureText(brand.name).width > W - 120 && size > 60) { size -= 6; c.font = `900 ${size}px Montserrat`; }
  c.fillStyle = fg; c.fillText(brand.name, W / 2, 645);
  c.font = '700 60px Montserrat'; c.fillStyle = sub; c.fillText(brand.tag, W / 2, 645 + size + 10);
  if (brand.cta) { c.font = '900 75px Montserrat'; const bw = Math.max(750, c.measureText(brand.cta).width + 120);
    c.fillStyle = btnBg; roundRect(c, (W - bw) / 2, 960, bw, 150, 75); c.fill(); c.fillStyle = btnFg; c.fillText(brand.cta, W / 2, 990); }
  c.font = '800 81px Montserrat'; c.fillStyle = fg; c.fillText(brand.phone, W / 2, 1185);
  c.font = '500 48px Montserrat'; c.fillStyle = site; c.fillText(brand.site, W / 2, 1305);
  c.restore();
}

// ---------- frame composer (shared by render + preview) ----------
function composeFrame(c, video, t, D, p, brand, opts, hook) {
  const z = 1 + p.zooms.reduce((acc, zt) => acc + (t >= zt && t < zt + 0.7 ? 0.07 * Math.sin(Math.PI * Math.min(1, (t - zt) / 0.7)) + 0.03 : 0), 0);
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  coverDraw(c, video, video.videoWidth, video.videoHeight, z);
  drawBroll(c, p, t);
  if (opts.captions) drawCaptions(c, p.chunks, t, brand);
  drawEmoji(c, p, t);
  drawHook(c, hook, t, brand.color, brand.hookTheme);
  if (opts.bar) { c.fillStyle = brand.color; c.fillRect(0, H - 15, W * t / D, 15); }
  if (opts.end) drawEnd(c, t, D, brand);
  if (!unlocked()) { c.save(); c.globalAlpha = 0.55; c.fillStyle = '#fff'; c.font = '700 30px Montserrat'; c.textAlign = 'right'; c.fillText('made with clip-ship', W - 40, H - 48); c.restore(); }
}
function readOpts(item) {
  return { captions: $('optCaptions').checked && item.captions, emoji: $('optEmoji').checked, zoom: $('optZoom').checked, bar: $('optBar').checked, end: $('optEnd').checked };
}
async function loadFonts() { await Promise.all(['800 60px Montserrat', '60px Anton', '900 60px Montserrat', '700 60px Montserrat', '500 60px Montserrat'].map(f => document.fonts.load(f).catch(() => {}))); }
// Preview: one still frame at time t (default: a moment with speech after the hook)
async function preview(item, setStatus, atEnd = false) {
  const brand = readBrand(), opts = readOpts(item); await loadFonts();
  const video = document.createElement('video'); video.src = item.url; video.muted = true; video.playsInline = true;
  await new Promise((r, j) => { video.onloadedmetadata = r; video.onerror = () => j(new Error('Could not open video')); });
  const D = video.duration;
  let words = []; if (opts.captions || opts.emoji) { try { words = item.words ?? (item.words = await transcribe(item, setStatus)); } catch (e) { console.warn(e); } }
  const p = plan(words, D, { ...opts, words: +brand.capWords }); if (!opts.captions) p.chunks = [];
  let t = atEnd === true ? D - 1 : atEnd === 'hook' ? 1.6 : (item.previewT ?? 1.2);
  if (atEnd === false && item.previewT == null) { const w = words.find(w => w.start > HOOK_SECS + 0.5); if (w) t = w.start + 0.05; else t = Math.min(1.2, D / 2); }
  video.currentTime = t; await new Promise(r => video.onseeked = r);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  composeFrame(cv.getContext('2d'), video, t, D, p, brand, opts, wrapHook(item.hook || ''));
  return cv;
}

// ---------- render ----------
function pickMime() {
  for (const m of ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'])
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}
async function render(item, setStatus, setProgress) {
  const brand = readBrand(), opts = readOpts(item);
  await loadFonts();
  const video = document.createElement('video'); video.src = item.url; video.playsInline = true; video.crossOrigin = 'anonymous';
  await new Promise((r, j) => { video.onloadedmetadata = r; video.onerror = () => j(new Error('Could not open video')); });
  const D = video.duration;
  let words = [];
  if (opts.captions || opts.emoji || broll.length || opts.zoom) { try { words = item.words ?? (item.words = await transcribe(item, setStatus)); } catch (e) { console.warn(e); words = []; } }
  const p = plan(words, D, { ...opts, words: +brand.capWords }); if (!opts.captions) p.chunks = [];
  const hook = wrapHook(item.hook || '');
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; const c = canvas.getContext('2d');
  const ac = new AudioContext(); const srcNode = ac.createMediaElementSource(video); const dest = ac.createMediaStreamDestination(); srcNode.connect(dest);
  const stream = new MediaStream([...canvas.captureStream(FPS).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const mime = pickMime(); const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 9_000_000, audioBitsPerSecond: 160_000 });
  const parts = []; rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise(r => rec.onstop = r);
  setStatus('Rendering…');
  const draw = () => { composeFrame(c, video, video.currentTime, D, p, brand, opts, hook); setProgress(video.currentTime / D); };
  let raf; const loop = () => { draw(); if (!video.ended) raf = requestAnimationFrame(loop); };
  await ac.resume(); rec.start(250); await video.play(); loop();
  await new Promise(r => video.onended = r); draw(); cancelAnimationFrame(raf);
  await new Promise(r => setTimeout(r, 300)); rec.stop(); await done; ac.close();
  const type = mime.split(';')[0] || 'video/webm';
  return { blob: new Blob(parts, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm' };
}

// ---------- queue UI ----------
const queue = [];
const ICON = { play: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  dl: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 4v12M7 11l5 5 5-5M5 20h14"/></svg>' };
function updateCount() {
  $('qcount').textContent = queue.length ? `${queue.length} clip${queue.length > 1 ? 's' : ''}` : '';
  $('empty').style.display = queue.length ? 'none' : 'block'; $('renderAll').disabled = !queue.length;
}
function setChip(item, text, cls = '') { const c = item.el.querySelector('.chip'); c.textContent = text; c.className = 'chip ' + cls; item.el.classList.toggle('busy', cls === 'run'); }
function openModal({ img, video }) {
  const pv = $('preview'), v = pv.querySelector('video'), i = pv.querySelector('img');
  v.style.display = video ? 'block' : 'none'; i.style.display = img ? 'block' : 'none';
  if (video) { v.src = video; v.play().catch(() => {}); } if (img) i.src = img;
  pv.style.display = 'flex';
}
const ONE = matchMedia('(max-width: 640px)').matches; // phones: one clip at a time
function addFiles(files) {
  files = [...files].filter(f => f.type.startsWith('video/'));
  if (ONE && files.length) { files = files.slice(0, 1); queue.splice(0).forEach(it => it.el.remove()); }
  for (const file of files) {
    if (!file.type.startsWith('video/')) continue;
    const item = { file, url: URL.createObjectURL(file), hook: '', captions: true };
    const el = document.createElement('div'); el.className = 'item';
    el.innerHTML = `
      <div class="thumbwrap"><video src="${item.url}#t=1" muted playsinline preload="metadata"></video><img class="thumb" style="display:none" alt=""><span class="play">Preview</span></div>
      <div class="meta">
        <div class="titlerow"><div class="name"></div><span class="chip">Ready</span></div>
        <div><div class="lbl" style="margin-bottom:6px">Hook · first 4 seconds</div>
          <textarea class="hook" rows="2" placeholder="THE BEFORE AND AFTER | YOU HAVE TO SEE"></textarea></div>
        <label class="toggle"><input type="checkbox" class="cap" checked><span class="sw"></span>Captions <small>· turn off if the video already has them</small></label>
        <div class="actions">
          <div class="seg"><button class="pv">Captions</button><button class="pvh">Hook</button><button class="pve">End card</button></div>
          <button class="btn gold go">${ICON.play} Render</button>
          <span class="out"></span>
          <button class="btn dark icon rm" title="Remove">✕</button>
        </div>
        <div class="bar"><i></i></div>
        <div class="status">Pick a style on the right, add a hook, then preview or render.</div>
      </div>`;
    el.querySelector('.name').textContent = file.name.replace(/\.[^.]+$/, '');
    el.querySelector('.hook').oninput = (e) => item.hook = e.target.value;
    el.querySelector('.cap').onchange = (e) => { item.captions = e.target.checked; };
    el.querySelector('.rm').onclick = () => { queue.splice(queue.indexOf(item), 1); el.remove(); updateCount(); drawCal(); };
    el.querySelector('.go').onclick = () => run(item);
    el.querySelector('.thumbwrap').onclick = () => item.outUrl ? openModal({ video: item.outUrl }) : (item.pvImg ? openModal({ img: item.pvImg }) : openModal({ video: item.url }));
    const showPv = async (which) => { const st = el.querySelector('.status'); setChip(item, 'Previewing', 'run'); st.textContent = 'Building preview…';
      try { const cv = await preview(item, s => st.textContent = s, which); item.pvImg = cv.toDataURL('image/jpeg', .88);
        const img = el.querySelector('.thumb'); img.src = item.pvImg; img.style.display = 'block'; el.querySelector('video').style.display = 'none';
        st.textContent = 'Preview ready. Click the thumbnail to see it full size.'; setChip(item, item.outUrl ? 'Rendered' : 'Ready', item.outUrl ? 'ok' : ''); }
      catch (e) { st.textContent = 'Error: ' + e.message; setChip(item, 'Error', 'err'); } };
    el.querySelector('.pv').onclick = () => showPv(false);
    el.querySelector('.pvh').onclick = () => showPv('hook');
    el.querySelector('.pve').onclick = () => showPv(true);
    item.el = el; queue.push(item); $('queue').append(el);
  }
  updateCount();
}
let busy = false;
async function run(item) {
  if (busy) return;
  if (!unlocked() && usedToday() >= GATE.free) { item.el.querySelector('.status').textContent = 'Free limit reached for today. Add your email above to keep going.'; updateGate('Free limit reached for today. Add your email to unlock.'); $('gate').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  busy = true;
  const st = item.el.querySelector('.status'), bar = item.el.querySelector('.bar i'), out = item.el.querySelector('.out');
  item.el.querySelectorAll('button').forEach(b => b.disabled = true); setChip(item, 'Rendering', 'run'); bar.parentElement.classList.remove('det'); bar.style.width = '0';
  try {
    const { blob, ext } = await render(item, (s) => st.textContent = s, (f) => { bar.parentElement.classList.add('det'); bar.style.width = `${Math.round(f * 100)}%`; st.textContent = `Rendering… ${Math.round(f * 100)}%`; });
    const url = URL.createObjectURL(blob), name = item.file.name.replace(/\.[^.]+$/, '') + `_clipship.${ext}`; item.outUrl = url; item.outName = name;
    out.innerHTML = `<a class="dl" href="${url}" download="${escH(name)}">${ICON.dl} Download</a>`;
    st.textContent = `Done · ${(blob.size / 1e6).toFixed(1)} MB ${ext.toUpperCase()} · click the thumbnail to watch`; bar.style.width = '100%'; setChip(item, 'Rendered', 'ok'); if (!unlocked()) { bumpUse(); updateGate(); } drawCal();
  } catch (e) { console.error(e); st.textContent = 'Error: ' + e.message; setChip(item, 'Error', 'err'); }
  item.el.querySelectorAll('button').forEach(b => b.disabled = false); busy = false;
}
$('renderAll').onclick = async () => { $('globalStatus').textContent = 'Rendering all…'; for (const it of queue) { if (!it.outUrl) await run(it); } $('globalStatus').textContent = 'All done ✔'; };
$('preview').onclick = (e) => { if (e.target.id === 'preview') { e.currentTarget.style.display = 'none'; e.currentTarget.querySelector('video').pause(); } };
const drop = $('drop');
drop.onclick = () => $('fileIn').click();
$('fileIn').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); };
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { if (!drop.contains(e.target)) { e.preventDefault(); addFiles(e.dataTransfer.files); } });

// ---------- side panel: tabs + visual theme cards ----------
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === 'tab-' + b.dataset.tab));
});
function syncCards() {
  for (const [cards, sel] of [['capCards', 'capTheme'], ['hookCards', 'hookTheme'], ['endCards', 'endTheme']])
    document.querySelectorAll(`#${cards} .tcard`).forEach(c => c.classList.toggle('on', c.dataset.v === $(sel).value));
}
for (const [cards, sel] of [['capCards', 'capTheme'], ['hookCards', 'hookTheme'], ['endCards', 'endTheme']])
  document.querySelectorAll(`#${cards} .tcard`).forEach(c => c.onclick = () => { $(sel).value = c.dataset.v; syncCards(); });
syncCards();
$('preset').addEventListener('change', () => setTimeout(syncCards));


// ---------- free tier (soft limits in the browser; link imports are also limited on the server) ----------
const GATE = { free: 3, key: 'clipship.unlocked' };
const today = () => new Date().toISOString().slice(0, 10);
const unlocked = () => !!load(GATE.key, '');
const usedToday = () => { const u = load('clipship.usage', {}); return u.d === today() ? u.n : 0; };
const bumpUse = () => save('clipship.usage', { d: today(), n: usedToday() + 1 });
function updateGate(msg) {
  const g = $('gate'); if (!g) return;
  if (unlocked()) { g.querySelector('.gmsg').textContent = 'Unlocked: link import on, no watermark.'; g.querySelector('form').style.display = 'none'; g.classList.add('ok'); return; }
  const left = Math.max(0, GATE.free - usedToday());
  g.querySelector('.gmsg').textContent = msg || `Free: ${left} of ${GATE.free} clips left today (small watermark). Add your email for unlimited clips, no watermark, the full calendar and the Claude skill.`;
}
$('gateForm').onsubmit = async (e) => {
  e.preventDefault(); const email = $('gateEmail').value.trim(); if (!/^\S+@\S+\.\S+$/.test(email)) return;
  try { await fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ 'form-name': 'clip-ship-leads', email, source: 'studio' }).toString() }); } catch {}
  save(GATE.key, email); updateGate();
  const pending = new URLSearchParams(location.search).get('link'); if (pending && !$('linkIn').value) $('linkIn').value = pending;
};
updateGate();

// ---------- import from link (needs the clip-ship importer server; see server/README.md) ----------
const CFG_URL = (window.CLIPSHIP_CONFIG?.importerUrl || '').replace(/\/+$/, '');
const imp = load('clipship.importer', { url: '', token: '' });
if (!imp.url && CFG_URL && !CFG_URL.includes('PASTE-YOUR')) imp.url = CFG_URL;
$('impUrl').value = imp.url; $('impTok').value = imp.token;
$('linkCfg').onclick = () => { const s = $('linkSettings'); s.style.display = s.style.display === 'none' ? 'grid' : 'none'; };
$('impSave').onclick = () => { imp.url = $('impUrl').value.trim().replace(/\/+$/, ''); imp.token = $('impTok').value.trim(); save('clipship.importer', imp); $('linkStatus').textContent = 'Importer saved.'; $('linkSettings').style.display = 'none'; };
async function importLink() {
  const link = $('linkIn').value.trim(); if (!link) return;
  if (!imp.url) { $('linkSettings').style.display = 'grid'; $('linkStatus').textContent = 'Importer not set up yet: add the server URL in config.js (or ⚙).'; return; }
  $('linkGo').disabled = true; $('linkGo').classList.add('spin'); document.querySelector('.uploader').classList.add('importing');
  const t0 = Date.now(), tick = () => { $('linkStatus').textContent = `Fetching video… ${Math.round((Date.now() - t0) / 1000)}s (can take a minute)`; }; tick(); const timer = setInterval(tick, 1000);
  try {
    const r = await fetch(`${imp.url}/fetch?url=${encodeURIComponent(link)}`, imp.token ? { headers: { 'X-ClipShip-Token': imp.token } } : {});
    if (!r.ok) { let m = `Error ${r.status}`; try { m = (await r.json()).detail || m; } catch {} throw new Error(m); }
    const blob = await r.blob(); const name = r.headers.get('X-Title') || 'imported.mp4';
    clearInterval(timer); addFiles([new File([blob], name, { type: 'video/mp4' })]);
    $('linkStatus').textContent = `Imported “${name}” (${(blob.size / 1e6).toFixed(1)} MB).`; $('linkIn').value = '';
  } catch (e) { clearInterval(timer); $('linkStatus').textContent = 'Import failed: ' + e.message; }
  clearInterval(timer); document.querySelector('.uploader').classList.remove('importing');
  $('linkGo').disabled = false; $('linkGo').classList.remove('spin');
}
$('linkGo').onclick = importLink;
$('linkIn').onkeydown = (e) => { if (e.key === 'Enter') importLink(); };

// ---------- arrive from the start page: ?link=… or #upload ----------
{ const q = new URLSearchParams(location.search).get('link');
  if (q) { $('linkIn').value = q; importLink(); }
  if (location.hash === '#upload') $('drop').scrollIntoView({ block: 'center' }); }

// ---------- posting calendar (on screen + CSV + JSON for AI agents) ----------
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
{ const t = new Date(); t.setDate(t.getDate() + 1); $('calStart').value = iso(t); }
function calRows() {
  const b = readBrand(), done = queue.filter(i => i.outUrl), start = new Date($('calStart').value + 'T12:00:00'), rows = [];
  done.forEach((it, k) => {
    const d = new Date(start); d.setDate(start.getDate() + k);
    const hook = (it.el.querySelector('.hook').value || it.file.name.replace(/\.[^.]+$/, '')).replace(/\s*\|\s*/g, ' ').trim();
    const caption = `${hook}\n\n${[b.cta, b.site].filter(Boolean).join(' · ')}`.trim();
    const base = { date: iso(d), clip_file: it.outName, hook, caption, status: 'READY' };
    rows.push({ ...base, time_local: '12:00', platform: 'Instagram Reel + Facebook Reel' });
    if ([1, 3, 5].includes(d.getDay())) rows.push({ ...base, time_local: '08:00', platform: 'LinkedIn' });
  });
  return rows.sort((a, z) => (a.date + a.time_local).localeCompare(z.date + z.time_local));
}
function drawCal() {
  const rows = calRows(); $('cal').style.display = rows.length ? 'block' : 'none'; if (!rows.length) return;
  const g = $('calGrid'); g.innerHTML = ''; const start = new Date($('calStart').value + 'T12:00:00');
  const days = Math.max(7, Math.ceil((new Date(rows[rows.length - 1].date + 'T12:00:00') - start) / 864e5 / 7 + 1) * 7);
  for (let i = 0; i < days; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i); const posts = rows.filter(r => r.date === iso(d));
    const c = document.createElement('div'); c.className = 'calday' + (posts.length ? '' : ' empty');
    const h = document.createElement('div'); h.className = 'd'; h.textContent = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); c.append(h);
    posts.forEach(r => { const p = document.createElement('div'); p.className = 'p'; const t = document.createElement('b'); t.textContent = `${r.time_local} · ${r.platform.replace('Instagram Reel + Facebook Reel', 'Reels + FB')}`; p.append(t, document.createTextNode(r.hook)); c.append(p); });
    g.append(c);
  }
  $('calNote').textContent = unlocked() ? `${rows.length} posts from ${queue.filter(i => i.outUrl).length} clips. Make more clips to fill the month.`
    : `${rows.length} posts from your free clips. Add your email above for unlimited clips and a full 30-day calendar.`;
}
function dl(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
$('calCsv').onclick = () => { const r = calRows(), cols = ['date', 'time_local', 'platform', 'clip_file', 'hook', 'caption', 'status']; dl('clip-ship-calendar.csv', [cols.join(','), ...r.map(x => cols.map(c => csvCell(x[c])).join(','))].join('\n'), 'text/csv'); };
$('calJson').onclick = () => dl('posting_manifest.json', JSON.stringify({ generator: 'clip-ship', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, note: 'Hand this to your posting agent. Post clip_file with caption at date + time_local on platform. Get approval before posting.', posts: calRows() }, null, 1), 'application/json');
$('calStart').onchange = drawCal;

// ---------- feature ideas ----------
$('ideaForm').onsubmit = async (e) => {
  e.preventDefault(); const idea = $('ideaText').value.trim(); if (!idea) return;
  try { await fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ 'form-name': 'clip-ship-ideas', type: $('ideaType').value, idea, email: load('clipship.unlocked', '') || '', source: 'studio' }).toString() }); $('ideaMsg').textContent = 'Thanks! Got it.'; $('ideaText').value = ''; }
  catch { $('ideaMsg').textContent = 'Could not send. Try again in a moment.'; }
};
