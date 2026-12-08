'use strict';
if (typeof window === 'undefined') global.window = {};   // в Node (сервер) нужен только разбор фраз
// Голос: Android (мост window.Voice → window.onSpeech) или браузер (Web Speech API). Нечёткое сравнение ru/lat.
const VOICE_KEYS = {
  diffindo: ['diffindo', 'difindo'], reducto: ['reducto'], confringo: ['confringo'], bombarda: ['bombarda'],
  incendio: ['incendio', 'insendio'], glacius: ['glacius', 'glasius', 'glatsius'], rictusempra: ['rictusempra', 'riktusempra'],
  expelliarmus: ['expelliarmus', 'ekspeliarmus'], accio: ['accio', 'aksio', 'akcio'], stupefy: ['stupefy', 'stupefai'],
  protego: ['protego'], protego_maxima: ['protego maxima', 'protego maksima'], finite: ['finite', 'finite incantatem'],
  episkey: ['episkey', 'episkei'], vulnera: ['vulnera sanentur', 'vulnera'],
  rest: ['rest', 'otdih', 'propusk', 'vosstanovlenie', 'pas'],
};
const RU2LAT = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ы: 'i', э: 'e',
  ю: 'u', я: 'ya', ь: '', ъ: '' };
function normSpeech(s) {
  s = String(s).toLowerCase().replace(/ё/g, 'е');
  let o = ''; for (const ch of s) o += RU2LAT[ch] ?? ch;
  return o.replace(/x/g, 'ks').replace(/c/g, 's').replace(/k/g, 's').replace(/w/g, 'v').replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let p = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
  return p[n];
}
function matchSpell(phrase) {
  const words = normSpeech(phrase).split(' ').filter(Boolean);
  let best = null;
  for (const [id, keys] of Object.entries(VOICE_KEYS)) for (const key of keys) {
    const k = normSpeech(key).replace(/ /g, ''), kw = key.split(' ').length;
    for (let n = 1; n <= 3; n++) for (let i = 0; i + n <= words.length; i++) {
      const c = words.slice(i, i + n).join('');
      const sc = 1 - lev(c, k) / Math.max(c.length, k.length);
      const rank = sc + kw * 0.001;               // при равенстве — длинное заклинание («Протего Максима», а не «Протего»)
      if (!best || rank > best.rank) best = { id, score: sc, rank };
    }
  }
  return best && best.score >= 0.75 ? best : null;
}

// для распознанной фразы (Whisper): первое по порядку заклинание — модель иногда дописывает лишнее из подсказки
function matchSpellFirst(phrase) {
  const words = normSpeech(phrase).split(' ').filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    let best = null;
    for (const [id, keys] of Object.entries(VOICE_KEYS)) for (const key of keys) {
      const k = normSpeech(key).replace(/ /g, ''), kw = key.split(' ').length;
      for (let n = 1; n <= 3 && i + n <= words.length; n++) {
        const c = words.slice(i, i + n).join('');
        const sc = 1 - lev(c, k) / Math.max(c.length, k.length), rank = sc + kw * 0.001;
        if (sc >= 0.75 && (!best || rank > best.rank)) best = { id, score: sc, rank };
      }
    }
    if (best) return best;
  }
  return null;
}
if (typeof module !== 'undefined' && module.exports) { module.exports = { matchSpell, matchSpellFirst, normSpeech }; }

var VOICE = { onPhrase: null, listening: false, level: 0, heard: '', heardT: 0 };
window.onSpeech = (list, final) => {
  const arr = Array.isArray(list) ? list : [String(list)];
  VOICE.heard = arr[0] || ''; VOICE.heardT = 2.5;
  VOICE.onPhrase && VOICE.onPhrase(arr, !!final);
};
window.onMicLevel = v => { VOICE.level = Math.max(0, Math.min(1, (v + 2) / 12)); };
window.onMicState = on => { VOICE.listening = !!on; };

let webRec = null;
function startVoice() {
  if (window.Voice) { try { window.Voice.start(); } catch (e) {} return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  if (webRec) { try { webRec.start(); } catch (e) {} return; }
  webRec = new SR(); webRec.lang = 'ru-RU'; webRec.continuous = true; webRec.interimResults = true; webRec.maxAlternatives = 4;
  webRec.onstart = () => { VOICE.listening = true; };
  webRec.onend = () => { VOICE.listening = false; setTimeout(() => { try { webRec.start(); } catch (e) {} }, 300); };
  webRec.onresult = e => {
    const r = e.results[e.results.length - 1];
    const alts = []; for (let i = 0; i < r.length; i++) alts.push(r[i].transcript);
    window.onSpeech(alts, r.isFinal);
    VOICE.level = 0.6;
  };
  try { webRec.start(); } catch (e) {}
}
