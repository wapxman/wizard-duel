'use strict';
// Живой голос для онлайн-дуэли: микрофон через getUserMedia (с подавлением эха), детектор речи режет фразы,
// фраза (int16, 16 кГц) уходит на сервер: тот пересылает её сопернику и распознаёт заклинание (Whisper).
// Голос соперника проигрывается как есть, с лёгким эхом зала.
const LIVE = {
  on: false, level: 0, speaking: false, muteUntil: 0, onClip: null, err: '',
  stream: null, ctx: null, node: null,
};

LIVE.start = async function () {
  if (LIVE.on) return true;
  try {
    LIVE.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  } catch (e) { LIVE.err = 'Нет доступа к микрофону'; return false; }
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') try { await ctx.resume(); } catch (e) {}
  const src = ctx.createMediaStreamSource(LIVE.stream);
  const node = ctx.createScriptProcessor(2048, 1, 1);
  const ratio = ctx.sampleRate / 16000;
  // детектор речи
  const FRAME = 320;                     // 20 мс при 16 кГц
  let carry = new Float32Array(0), pos = 0;
  let floor = 0.01, inSpeech = false, speechFrames = 0, silence = 0;
  const pre = [];                        // 300 мс до начала фразы
  let clip = [];
  node.onaudioprocess = ev => {
    const inp = ev.inputBuffer.getChannelData(0);
    // понижение частоты до 16 кГц (усреднение)
    const outLen = Math.floor((inp.length + pos) / ratio);
    const down = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const a = Math.floor(i * ratio - pos), b = Math.min(inp.length, Math.floor((i + 1) * ratio - pos));
      let s = 0, n = 0; for (let j = Math.max(0, a); j < b; j++) { s += inp[j]; n++; }
      down[i] = n ? s / n : 0;
    }
    pos = (inp.length + pos) - outLen * ratio;
    const buf = new Float32Array(carry.length + down.length); buf.set(carry); buf.set(down, carry.length);
    let off = 0;
    for (; off + FRAME <= buf.length; off += FRAME) frame(buf.subarray(off, off + FRAME));
    carry = buf.slice(off);
  };
  function frame(f) {
    let e = 0; for (let i = 0; i < f.length; i++) e += f[i] * f[i];
    const rms = Math.sqrt(e / f.length);
    LIVE.level = Math.min(1, rms * 12);
    const muted = performance.now() < LIVE.muteUntil;
    if (muted) { inSpeech = false; clip = []; speechFrames = 0; pre.length = 0; LIVE.speaking = false; return; }
    if (!inSpeech) floor = floor * 0.97 + Math.min(rms, 0.05) * 0.03;
    const thr = Math.max(0.014, floor * 3.2);
    const copy = Float32Array.from(f);
    if (!inSpeech) {
      pre.push(copy); if (pre.length > 15) pre.shift();
      if (rms > thr) { if (++speechFrames >= 3) { inSpeech = true; LIVE.speaking = true; clip = pre.splice(0); silence = 0; } }
      else speechFrames = 0;
    } else {
      clip.push(copy);
      silence = rms > thr * 0.7 ? 0 : silence + 1;
      if (silence >= 30 || clip.length >= 225) finish();       // 600 мс тишины или 4,5 с
    }
  }
  function finish() {
    inSpeech = false; speechFrames = 0; LIVE.speaking = false;
    const n = clip.length * FRAME; if (clip.length < 18) { clip = []; return; }   // короче ~0,35 с — шум
    const pcm = new Int16Array(n); let k = 0;
    for (const f of clip) for (let i = 0; i < f.length; i++) pcm[k++] = Math.max(-32768, Math.min(32767, f[i] * 32767));
    clip = [];
    LIVE.onClip && LIVE.onClip(pcm);
  }
  src.connect(node); node.connect(ctx.destination);   // ScriptProcessor работает только подключённым (на выходе тишина)
  LIVE.ctx = ctx; LIVE.node = node; LIVE.on = true; LIVE.err = '';
  return true;
};

LIVE.stop = function () {
  if (!LIVE.on) return;
  try { LIVE.node.disconnect(); LIVE.stream.getTracks().forEach(t => t.stop()); LIVE.ctx.close(); } catch (e) {}
  LIVE.on = false; LIVE.level = 0; LIVE.speaking = false;
};

function pcmToB64(pcm) {
  const u8 = new Uint8Array(pcm.buffer); let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToPcm(b64) {
  const s = atob(b64), u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return new Int16Array(u8.buffer);
}

// проигрывание голоса соперника; возвращает длительность в секундах
let hallVerb = null;
function playVoice(ac, out, b64) {
  const pcm = b64ToPcm(b64), buf = ac.createBuffer(1, pcm.length, 16000), ch = buf.getChannelData(0);
  let peak = 0; for (let i = 0; i < pcm.length; i++) { ch[i] = pcm[i] / 32768; peak = Math.max(peak, Math.abs(ch[i])); }
  const gain = peak > 0.01 ? Math.min(4, 0.85 / peak) : 1;       // выравниваем громкость
  const src = ac.createBufferSource(); src.buffer = buf;
  const dry = ac.createGain(); dry.gain.value = gain;
  if (!hallVerb) {                                               // эхо каменного зала: импульс 1,3 с
    hallVerb = ac.createConvolver(); const len = ac.sampleRate * 1.3, ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    hallVerb.buffer = ir; const wet = ac.createGain(); wet.gain.value = 0.16; hallVerb.connect(wet).connect(out);
  }
  src.connect(dry).connect(out); dry.connect(hallVerb);
  src.start();
  return buf.duration;
}
