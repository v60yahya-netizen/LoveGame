const http = require('node:http');
const { randomBytes, randomInt } = require('node:crypto');

const questions = [
  ['كيف تحب تقضي يوم إجازة؟', 'نوم وراحة', 'طلعة جديدة', 'ألعاب ومسلسلات', 'زيارة الأصدقاء'],
  ['أي مكان تختار للسفر؟', 'شاطئ', 'جبال', 'مدينة كبيرة', 'ريف هادئ'],
  ['ما وجبتك المفضلة من هذه؟', 'بيتزا', 'برغر', 'باستا', 'أكل منزلي'],
  ['أي قوة خيالية تختار؟', 'الطيران', 'قراءة الأفكار', 'الاختفاء', 'إيقاف الوقت'],
  ['ما نوع الفيلم الذي تختاره؟', 'كوميديا', 'مغامرة', 'غموض', 'خيال علمي'],
  ['كيف تفضل الاحتفال بإنجاز؟', 'وجبة لذيذة', 'رحلة قصيرة', 'هدية بسيطة', 'يوم هادئ'],
  ['أي حيوان تختار ليرافقك في مغامرة خيالية؟', 'قط', 'بومة', 'ثعلب', 'تنين صغير'],
  ['ما الوقت الذي تحبه أكثر؟', 'الفجر', 'الظهر', 'الغروب', 'آخر الليل'],
  ['أي نشاط تتمنى تجربته؟', 'الرسم', 'الطبخ', 'التصوير', 'تعلم لغة'],
  ['ما المشروب الذي تختاره في يوم بارد؟', 'شوكولاتة ساخنة', 'شاي', 'قهوة', 'حليب دافئ']
];
const rooms = new Map();
const key = () => randomBytes(16).toString('hex');
function shuffledQuestions() {
  const items = [...questions];
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
function nameOf(value, fallback) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 24) : fallback;
}
function reset(room) {
  room.round = 0; room.questions = shuffledQuestions();
  room.answers = {}; room.ready = {}; room.scores = { A: 0, B: 0 };
}
function view(room, me) {
  const other = me === 'A' ? 'B' : 'A';
  const finished = room.round === room.questions.length;
  const revealed = Boolean(room.answers.A && room.answers.B);
  const q = room.questions[room.round];
  return {
    code: room.code, me, names: room.names, joined: Boolean(room.keys.B),
    round: room.round, total: room.questions.length, finished, revealed,
    question: q ? q[0] : '', options: q ? q.slice(1) : [],
    submitted: Boolean(room.answers[me]), otherSubmitted: Boolean(room.answers[other]),
    ready: Boolean(room.ready[me]), otherReady: Boolean(room.ready[other]),
    scores: room.scores, version: room.version,
    answers: revealed ? room.answers : null
  };
}
function api(path, data) {
  if (path === '/api/create') {
    let code;
    do { code = randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(code));
    const secret = key();
    const room = { code, keys: { A: secret, B: '' }, names: { A: nameOf(data.name, 'اللاعب الأول'), B: 'اللاعب الثاني' }, version: 0, touched: Date.now() };
    reset(room); rooms.set(code, room);
    return { key: secret, ...view(room, 'A') };
  }
  const room = rooms.get(String(data.code || '').trim().toUpperCase());
  if (!room) throw new Error('الغرفة غير موجودة أو انتهت صلاحيتها.');
  room.touched = Date.now();
  if (path === '/api/join') {
    if (room.keys.B) throw new Error('الغرفة ممتلئة.');
    const secret = key();
    room.keys.B = secret; room.names.B = nameOf(data.name, 'اللاعب الثاني'); room.version++;
    return { key: secret, ...view(room, 'B') };
  }
  const me = ['A', 'B'].find(p => room.keys[p] && room.keys[p] === data.key);
  if (!me) throw new Error('تعذر استعادة جلسة اللعب.');
  if (path === '/api/leave') {
    if (me === 'A') rooms.delete(room.code);
    else {
      room.keys.B = ''; room.names.B = 'اللاعب الثاني'; reset(room); room.version++;
    }
    return { left: true };
  }
  if (path === '/api/answer') {
    const valid = n => Number.isInteger(n) && n >= 0 && n < 4;
    if (!room.keys.B || room.round >= room.questions.length || room.answers[me] ||
        data.round !== room.round || !valid(data.own) || !valid(data.guess)) {
      throw new Error('تعذر إرسال الإجابة لهذه الجولة.');
    }
    room.answers[me] = { own: data.own, guess: data.guess };
    if (room.answers.A && room.answers.B) {
      if (room.answers.A.guess === room.answers.B.own) room.scores.A++;
      if (room.answers.B.guess === room.answers.A.own) room.scores.B++;
    }
    room.version++;
  } else if (path === '/api/next') {
    if (!room.keys.B || (!(room.answers.A && room.answers.B) && room.round !== room.questions.length) || data.round !== room.round) {
      throw new Error('انتظر حتى تكتمل الجولة.');
    }
    room.ready[me] = true;
    if (room.ready.A && room.ready.B) {
      if (room.round === room.questions.length) reset(room);
      else { room.round++; room.answers = {}; room.ready = {}; }
    }
    room.version++;
  } else if (path !== '/api/state') throw new Error('طلب غير معروف.');
  return view(room, me);
}

const page = String.raw`<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>أعرفك؟</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(145deg,#28234b,#673858);color:#fff;font-family:Tahoma,Arial,sans-serif;padding:18px}
main{width:min(100%,500px);padding:24px;background:#ffffff12;border:1px solid #ffffff30;border-radius:24px;box-shadow:0 15px 45px #150d2855}
h1,h2,p{margin:0 0 12px;line-height:1.6}h1,.center{text-align:center}.muted{color:#e5d6eb;font-size:14px}.box{padding:14px;border:1px solid #ffffff30;border-radius:15px;margin:12px 0;background:#ffffff0b}
input,button{font:inherit;border:0;border-radius:11px;padding:12px}input[type=text]{width:100%;margin:5px 0 12px;color:#251b36;background:white}button{cursor:pointer;font-weight:bold;background:#ffc0da;color:#34182d}button:disabled{opacity:.55;cursor:default}
.wide{width:100%;margin:4px 0}.secondary{background:#ffffff20;color:white;border:1px solid #ffffff38}.options{display:grid;grid-template-columns:1fr 1fr;gap:8px}.choice{display:flex;align-items:center;gap:6px;padding:10px;background:#ffffff15;border:1px solid #ffffff30;border-radius:10px;cursor:pointer}.choice:has(input:checked){background:#f3a9ce;color:#2d1730}.choice input{accent-color:#9b4276}.score{display:flex;justify-content:space-between;gap:8px}.error{color:#ffc6c6;min-height:20px;font-size:14px;margin-top:10px}.result{white-space:pre-line;line-height:1.8}[hidden]{display:none!important}
</style></head><body><main>
<h1>أعرفك؟ 💜</h1><p class="center muted">جاوب عن نفسك وتوقّع إجابة شريكك</p>
<section id="lobby" class="box"><label for="name">اسمك</label><input type="text" id="name" maxlength="24" placeholder="اكتب اسمك">
<button id="create" class="wide">إنشاء غرفة</button><p class="center muted">أو</p>
<label for="code">رمز الغرفة</label><input type="text" id="code" dir="ltr" maxlength="6" placeholder="ABC123">
<button id="join" class="wide secondary">الانضمام</button></section>
<section id="game" hidden>
<div class="box"><p id="room" class="center muted"></p><button id="share" class="wide secondary">نسخ رابط الدعوة</button></div>
<div id="score" class="box score"></div><p id="progress" class="center muted"></p>
<h2 id="question"></h2><div id="form" hidden>
<div class="box"><p>إجابتك أنت</p><div id="own" class="options"></div></div>
<div class="box"><p>ما توقعك لإجابة شريكك؟</p><div id="guess" class="options"></div></div>
<button id="submit" class="wide">إرسال الإجابتين</button></div>
<div id="result" class="box result" hidden></div>
<p id="status" class="center muted" aria-live="polite"></p>
<button id="next" class="wide" hidden>الجولة التالية</button>
<button id="leave" class="wide secondary">مغادرة الغرفة</button>
</section><p id="error" class="error center" role="status"></p>
</main><script>
const el = id => document.getElementById(id);
const storageKey = 'akrfak-session';
let session = null, state = null, busy = false, draft = {own: null, guess: null};
const invited = new URLSearchParams(location.search).get('room');
if (invited) el('code').value = invited.toUpperCase().slice(0, 6);
function message(text) { el('error').textContent = text || ''; }
async function call(path, data) {
  const response = await fetch('/api/' + path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'حدث خطأ.');
  return result;
}
function save(value) {
  session = value;
  try { sessionStorage.setItem(storageKey, JSON.stringify(value)); } catch {}
}
function clear() {
  session = null; state = null; draft = {own:null, guess:null};
  try { sessionStorage.removeItem(storageKey); } catch {}
  el('lobby').hidden = false; el('game').hidden = true;
}
function other(s) { return s.me === 'A' ? 'B' : 'A'; }
function choices(id, s) {
  const target = el(id); target.replaceChildren();
  s.options.forEach((option, i) => {
    const label = document.createElement('label'); label.className = 'choice';
    const radio = document.createElement('input'); radio.type = 'radio'; radio.name = id; radio.checked = draft[id] === i;
    radio.onchange = () => { draft[id] = i; el('submit').disabled = draft.own === null || draft.guess === null; };
    label.append(radio, document.createTextNode(option)); target.appendChild(label);
  });
}
function render(s) {
  if (!session || s.code !== session.code || (state && s.version < state.version)) return;
  if (state && s.version === state.version) return;
  if (!state || s.round !== state.round || (!s.joined && state.joined)) draft = {own:null, guess:null};
  state = s;
  el('lobby').hidden = true; el('game').hidden = false;
  el('room').textContent = 'رمز الغرفة ' + s.code;
  el('score').replaceChildren();
  for (const p of ['A','B']) {
    const item = document.createElement('span'); item.textContent = s.names[p] + ' · ' + s.scores[p] + ' نقطة'; el('score').appendChild(item);
  }
  el('progress').textContent = s.finished ? 'النتيجة النهائية' : 'الجولة ' + (s.round+1) + ' من ' + s.total;
  el('question').textContent = s.finished ? 'انتهى التحدي!' : s.question;
  el('form').hidden = !s.joined || s.submitted || s.finished;
  el('result').hidden = !s.revealed || s.finished;
  el('next').hidden = !(s.revealed || s.finished);
  el('next').disabled = s.ready;
  el('next').textContent = s.finished ? 'العبوا من جديد' : 'الجولة التالية';
  const op = other(s);
  if (!el('form').hidden) {
    choices('own', s); choices('guess', s);
    el('submit').disabled = draft.own === null || draft.guess === null;
  }
  if (s.revealed && !s.finished) {
    const a = s.answers;
    el('result').textContent = 'إجابتك: ' + s.options[a[s.me].own] + '\n' +
      'إجابة ' + s.names[op] + ': ' + s.options[a[op].own] + '\n' +
      'توقعك: ' + s.options[a[s.me].guess] + (a[s.me].guess === a[op].own ? ' ✓' : ' ✗') + '\n' +
      'توقع الشريك: ' + s.options[a[op].guess] + (a[op].guess === a[s.me].own ? ' ✓' : ' ✗');
  }
  const a = s.scores.A, b = s.scores.B;
  el('status').textContent = !s.joined ? 'بانتظار انضمام اللاعب الثاني…' :
    s.finished ? (a === b ? 'تعادل في النقاط!' : 'الفائز ' + s.names[a > b ? 'A' : 'B'] + ' 🎉') + (s.ready ? ' · بانتظار الشريك' : '') :
    s.revealed ? (s.ready ? 'بانتظار الشريك للمتابعة…' : '') :
    s.submitted ? 'تم الإرسال، بانتظار الشريك…' : s.otherSubmitted ? 'الشريك أرسل إجابته.' : '';
}
async function enter(kind) {
  if (busy) return; busy = true; message('');
  try {
    const r = await call(kind, {name:el('name').value, code:el('code').value});
    save({code:r.code, key:r.key}); state = null; draft = {own:null, guess:null}; render(r);
  } catch(e) { message(e.message); } finally { busy = false; }
}
async function action(kind, extra) {
  if (!session || busy) return; busy = true; message('');
  const current = session;
  try {
    const r = await call(kind, {...current, ...extra});
    if (session === current) { if (kind === 'leave') clear(); else render(r); }
  } catch(e) { message(e.message); } finally { busy = false; }
}
async function poll() {
  if (!session || busy) return;
  const current = session; busy = true;
  try { const r = await call('state', current); if (session === current) render(r); }
  catch(e) {
    if (session === current) {
      if (e.message.includes('غير موجودة') || e.message.includes('استعادة جلسة')) clear();
      message(e.message);
    }
  } finally { busy = false; }
}
el('create').onclick = () => enter('create'); el('join').onclick = () => enter('join');
el('submit').onclick = () => action('answer', {round:state.round, ...draft});
el('next').onclick = () => action('next', {round:state.round});
el('leave').onclick = () => action('leave', {});
el('share').onclick = async () => {
  const url = new URL(location.origin + location.pathname); url.searchParams.set('room', session.code);
  try { await navigator.clipboard.writeText(url.toString()); message('تم نسخ رابط الدعوة.'); }
  catch { window.prompt('انسخ رابط الدعوة', url.toString()); }
};
try {
  const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
  if (saved && saved.code && saved.key && (!invited || invited.toUpperCase() === saved.code)) { session = saved; poll(); }
} catch {}
setInterval(poll, 1500);
</script></body></html>`;

const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (req.method === 'GET' && path === '/') {
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}); res.end(page); return;
  }
  if (req.method !== 'POST' || !path.startsWith('/api/')) { res.writeHead(404); res.end(); return; }
  try {
    req.setEncoding('utf8'); let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 4096) throw new Error('الطلب كبير جدًا.');
    }
    const result = api(path, JSON.parse(body || '{}'));
    res.writeHead(200, {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store'});
    res.end(JSON.stringify(result));
  } catch(e) {
    res.writeHead(400, {'Content-Type':'application/json; charset=utf-8'});
    res.end(JSON.stringify({error:e.message || 'حدث خطأ.'}));
  }
});
setInterval(() => {
  for (const [code, room] of rooms) if (Date.now() - room.touched > 86400000) rooms.delete(code);
}, 3600000).unref();
server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => {
  console.log('Game running on port ' + server.address().port);
});
