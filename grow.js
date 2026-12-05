// 말씀 친구 키우기 — 아이 계정, 매일 미션, 미니게임 경험치, 순위, 선생님 관리
'use strict';
const crypto = require('crypto');
const store = require('./store');

const STEPS = [0, 40, 120, 250];
const CHAR_IDS = ['plant', 'bird', 'fish', 'human'];
const GAME_IDS = ['puzzle', 'cross', 'bubble'];
const DAY_MS = 864e5;

// ── 날짜 (한국 시간) ──────────────────────────────────────
const kst = t => new Date((t == null ? Date.now() : t) + 9 * 36e5);
const today = () => kst().toISOString().slice(0, 10);
const addDays = (ds, n) => new Date(Date.parse(ds + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
const weekIdx = ds => (new Date(ds + 'T00:00:00Z').getUTCDay() + 6) % 7; // 월=0 … 일=6

// ── 기본 내용 (이번 주 설교: 고난 속에서 레벨업!) ──────────────
const DEFAULT_PACK = {
  title: '고난 속에서 레벨업!', passage: '야고보서 1:2-5',
  verses: [
    { ref: '야고보서 1:3 (쉬운성경)', text: '여러분은 믿음의 시련을 통하여 인내심이 성장한다는 것을 알고 있습니다.' },
    { ref: '요한복음 16:33 (쉬운성경)', text: '이 세상에서는 너희가 고난을 당할 것이다. 그러나 담대하여라! 내가 세상을 이기었다!' },
    { ref: '야고보서 1:5 (새번역)', text: '여러분 가운데 누구든지 지혜가 부족하거든, 모든 사람에게 아낌없이 주시고 나무라지 않으시는 하나님께 구하십시오.' },
  ],
  missions: [
    { t: '나를 힘들게 하는 ‘몬스터’를 기도로 하나님께 말하기', v: '도움 요청 버튼' },
    { t: '야고보서 1장 2~3절을 소리 내어 세 번 읽기', v: '시련은 인내를 만들어요' },
    { t: '하기 싫은 숙제나 정리를 도망치지 않고 끝까지 하기', v: '도망 대신 버티기' },
    { t: '힘들어 보이는 친구에게 “같이 기도해 줄게” 말하기', v: '우리는 같은 파티원' },
    { t: '오늘 감사한 일 세 가지를 적어 보기', v: '기쁘게 여기기로 정해요' },
    { t: '아기로 오신 예수님께 감사 기도 드리기', v: '레벨 1로 오신 예수님' },
    { t: '예배 드리고 말씀 퀴즈에 참여하기', v: '퀴즈 점수가 경험치로!' },
  ],
  cross: [
    { word: '기도', clue: '하나님께 누르는 ‘도움 요청 버튼’' }, { word: '도움', clue: '위험할 때 파티원에게 ○○을 요청해요' },
    { word: '기쁨', clue: '시험을 만나면 ○○으로 여기기로 정해요' }, { word: '시험', clue: '야고보서가 기쁘게 여기라고 한 여러 가지 ○○' },
    { word: '시련', clue: '믿음의 ○○을 통해 인내심이 자라요' }, { word: '인내심', clue: '무거운 짐 아래에서도 도망가지 않는 마음' },
    { word: '인생', clue: '게임처럼 ○○에도 몬스터가 찾아와요' }, { word: '하나님', clue: '만렙이시고 우리와 파티를 맺으신 분' },
    { word: '예수님', clue: '레벨 1, 아기로 이 땅에 오신 분' }, { word: '레벨업', clue: '어려운 보스를 이기면 일어나는 일' },
    { word: '성탄절', clue: '만렙 하나님이 아기로 오신 날' }, { word: '타임아웃', clue: '쓰러지지 않고 버티기만 해도 이기는 게임 모드' },
    { word: '몬스터', clue: '친구·성적·실패처럼 우리를 힘들게 하는 것' }, { word: '파티', clue: '하나님은 관전이 아니라 우리와 ○○를 맺으세요' },
  ],
};
// 이번 주 설교 퀴즈 (처음 설치했을 때 기본)
const DEFAULT_QUIZ = { title: '고난 속에서 레벨업!', analysis: null, questions: [
  ['오늘 말씀은 성경 어디에 있나요?', '야고보서', ['요한복음', '창세기', '시편']],
  ['게임에서 진짜 레벨업은 언제 일어나요?', '보스를 이길 때', ['쉬운 몬스터 잡을 때', '게임 끌 때', '아이템 살 때']],
  ['여러 가지 시험을 만나면 어떻게 여기래요?', '기쁘게', ['슬프게', '무섭게', '귀찮게']],
  ['믿음의 시련을 통해 자라는 것은?', '인내심', ['키', '용돈', '게임 실력']],
  ['‘인내’의 원래 뜻은 무엇일까요?', '도망가지 않기', ['꾹 참기만 하기', '화내기', '숨어 있기']],
  ['버티기만 해도 이기는 게임 모드는?', '타임아웃', ['관전 모드', '연습 모드', '자동 모드']],
  ['하나님은 우리와 무엇을 맺으세요?', '파티', ['관전', '내기', '싸움']],
  ['인생 몬스터를 만날 때 누를 버튼은?', '기도', ['게임 끄기', '혼자 참기', '잠자기']],
  ['성탄절은 누가 오신 날인가요?', '아기 예수님', ['산타', '천사', '임금님']],
  ['근육은 어떻게 더 강해질까요?', '상처가 회복되며', ['가만히 쉬면', '많이 먹으면', '잠을 자면']],
].map(([q, a, wrong], i) => { const pos = [1, 3, 0, 2, 1, 0, 3, 2, 0, 1][i]; const choices = [...wrong]; choices.splice(pos, 0, a); return { q, choices, answer: pos, explain: '' }; }) };
const DEFAULT_CLASSES = [{ id: 'c1', name: '1반' }, { id: 'c2', name: '2반' }, { id: 'c3', name: '3반' }];

let ctx = null; // server.js 에서 주는 것: { getQuiz, validateQuestions, cleanText, claude(content) }
const T = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// ── 데이터 접근 ──────────────────────────────────────────
const classes = () => store.get('classes', DEFAULT_CLASSES);
const kids = () => { let k = store.get('kids'); if (!k) { k = {}; store.set('kids', k); } return k; };
const pack = () => store.get('pack', DEFAULT_PACK);
const art = () => store.get('art', {});
const saveKids = () => store.touch('kids');
let tokenIndex = new Map();
function init(c) {
  ctx = c;
  tokenIndex = new Map();
  for (const [id, k] of Object.entries(kids())) for (const t of k.tokens || []) tokenIndex.set(t, id);
}

// ── 아이 상태 계산 ────────────────────────────────────────
const stageOf = xp => STEPS.filter(v => xp >= v).length - 1;
function streakOf(k, d) {
  let n = 0, x = k.days[d] === 'ok' ? d : addDays(d, -1);
  while (k.days[x] === 'ok') { n++; x = addDays(x, -1); }
  return n;
}
function missedOf(k, d) {
  if (k.days[d] === 'ok') return 0;
  let n = 0, x = addDays(d, -1);
  while (x >= k.joined && k.days[x] !== 'ok' && n < 7) { n++; x = addDays(x, -1); }
  return n;
}
function view(k) {
  const d = today(), wi = weekIdx(d), mon = addDays(d, -wi);
  const missed = missedOf(k, d);
  const week = Array.from({ length: 7 }, (_, i) => {
    const x = addDays(mon, i);
    return { date: x, s: k.days[x] === 'ok' ? 'ok' : x === d ? 'today' : x > d ? 'later' : x < k.joined ? 'none' : 'miss', quiz: k.quiz[x] || 0 };
  });
  return {
    id: k.id, name: k.name, cls: k.cls, clsName: (classes().find(c => c.id === k.cls) || {}).name || '',
    char: k.char, pet: k.pet, xp: k.xp, stage: stageOf(k.xp),
    today: d, day: wi, doneToday: k.days[d] === 'ok', streak: streakOf(k, d), missed, mood: missed >= 2 ? 2 : missed >= 1 ? 1 : 0,
    week, games: Object.fromEntries(GAME_IDS.map(g => [g, k.gx[g] === d])), quizToday: k.quiz[d] || 0,
  };
}
function content() {
  const p = pack(), q = ctx.getQuiz();
  const bubble = (q.questions || []).map(x => ({ q: x.q, a: x.choices[x.answer], wrong: x.choices.filter((_, i) => i !== x.answer) }))
    .filter(x => x.wrong.length >= 1);
  return { title: p.title, passage: p.passage, verses: p.verses, missions: p.missions, cross: p.cross, quiz: bubble };
}
function artVersions() {
  const a = art(), out = {};
  for (const id of CHAR_IDS) out[id] = (a[id] || [null, null, null, null]).map(x => x ? x.v : null);
  return out;
}
function prune(k) {
  const cut = addDays(today(), -70);
  for (const key of Object.keys(k.days)) if (key < cut) delete k.days[key];
  for (const key of Object.keys(k.quiz)) if (key < cut) delete k.quiz[key];
}

// ── 비밀번호(숫자 4자리) ──────────────────────────────────
const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 16).toString('hex');
const fails = new Map(); // kidId -> { n, until }
function checkPin(k, pin) {
  const f = fails.get(k.id) || { n: 0, until: 0 };
  if (f.until > Date.now()) return { locked: Math.ceil((f.until - Date.now()) / 1000) };
  const ok = crypto.timingSafeEqual(Buffer.from(hashPin(pin, k.salt), 'hex'), Buffer.from(k.pin, 'hex'));
  if (ok) { fails.delete(k.id); return { ok: true }; }
  f.n++; if (f.n >= 5) { f.until = Date.now() + 60e3; f.n = 0; }
  fails.set(k.id, f); return { ok: false };
}
function issueToken(k) {
  const t = crypto.randomBytes(18).toString('base64url');
  k.tokens = [...(k.tokens || []), t].slice(-6);
  for (const [t0, id] of [...tokenIndex]) if (id === k.id && !k.tokens.includes(t0)) tokenIndex.delete(t0);
  for (const x of k.tokens) tokenIndex.set(x, k.id);
  saveKids(); return t;
}
function kidFromReq(req) {
  const t = req.headers['x-kid'] || '';
  const id = t && tokenIndex.get(t);
  return id ? kids()[id] || null : null;
}
const kidFromToken = t => { const id = t && tokenIndex.get(t); return id ? kids()[id] || null : null; };
const findKid = (cls, name) => Object.values(kids()).find(k => k.cls === cls && k.name === name);
const cleanKidName = v => T(v, 10).replace(/\s/g, '');

// ── 경험치 ────────────────────────────────────────────────
function addXp(k, n) { k.xp = Math.max(0, Math.min(999999, (k.xp || 0) + n)); k.last = Date.now(); saveKids(); }
// 주일 퀴즈가 끝나면 server.js 에서 부름 — 하루 한 번
function awardQuiz(token, correct, total) {
  const k = kidFromToken(token);
  if (!k) return 0;
  const d = today();
  if (k.quiz[d]) return 0;
  const xp = Math.min(30, 10 + correct * 2);
  k.quiz[d] = xp; addXp(k, xp); prune(k);
  return xp;
}

// ── 순위 ─────────────────────────────────────────────────
function ranking(me) {
  const cl = classes(), name = id => (cl.find(c => c.id === id) || {}).name || '';
  const all = Object.values(kids()).sort((a, b) => b.xp - a.xp || a.name.localeCompare(b.name, 'ko'));
  const people = all.slice(0, 30).map(k => ({ name: k.name, cls: name(k.cls), xp: k.xp, char: k.char, stage: stageOf(k.xp), me: me && me.id === k.id }));
  let myRank = null;
  if (me) { const i = all.findIndex(k => k.id === me.id); myRank = i + 1; while (myRank > 1 && all[myRank - 2].xp === me.xp) myRank--; }
  const groups = cl.map(c => {
    const m = all.filter(k => k.cls === c.id);
    return { name: c.name, n: m.length, avg: m.length ? Math.round(m.reduce((s, k) => s + k.xp, 0) / m.length) : 0, mine: !!me && me.cls === c.id };
  }).filter(g => g.n).sort((a, b) => b.avg - a.avg);
  return { people, myRank, myXp: me ? me.xp : null, total: all.length, classes: groups };
}

// ── 설교 → 이번 주 전부 (퀴즈 + 미션 + 퍼즐 구절 + 가로세로) ───────
function weekPrompt(sermonText) {
  return `당신은 교회 초등부(소년부) 어린이를 위한 설교 분석가입니다. ${sermonText ? '아래' : '첨부한'} 설교를 읽고, 주일 예배 퀴즈와 한 주 동안 아이들이 앱에서 할 미션·게임 내용을 한 번에 만들어 주세요.

[분석]
- title: 설교 제목 (없으면 핵심을 담아 15자 이내), passage: 성경 본문 (예: "야고보서 1:2-5"), 없으면 ""
- summary: 아이들 눈높이 3문장 요약, keyPoints: 핵심 메시지 3개(각 30자 이내), application: 이번 주에 실천할 한 가지(40자 이내)

[questions — 주일 퀴즈 10문제, 4지선다]
- 설교에 실제로 나온 내용만. 본문 사실 약 40%, 핵심 메시지 약 40%, 삶의 적용 약 20%. 쉬운 문제부터.
- 문제 40자 이내, 보기 각 12자 이내. 정답은 하나, 오답도 그럴듯하게. answer는 정답 보기 번호(0부터), 정답 위치는 골고루.
- explain: 정답 해설 한 문장(40자 이내).

[missions — 월~일 7개]
- 월~토 6개는 설교 메시지를 삶에서 실천하는 쉽고 구체적인 행동(각 35자 이내), 일요일은 "예배 드리고 말씀 퀴즈에 참여하기". v는 설교 속 연결 한마디(15자 이내).

[verses — 말씀 퍼즐용 성경 구절 1~3개]
- 설교에 인용된 구절을 그대로. ref에 장절과 번역본 이름, text는 20~70자.

[cross — 가로세로 퀴즈 낱말 12~14개]
- word는 설교에 나온 핵심 단어(띄어쓰기 없는 2~5글자 한글), clue는 설교 내용으로 만든 쉬운 설명(30자 이내, 정답 단어는 ○로 가리기).
- 낱말끼리 같은 글자가 있어야 서로 엇갈리니, 같은 글자가 들어간 낱말을 여러 쌍 고르세요(예: 기도·기쁨·도움, 시험·시련, 하나님·예수님).

반드시 아래 형식의 JSON만 출력하세요. 다른 글은 쓰지 마세요.
{"title":"","passage":"","summary":"","keyPoints":["","",""],"application":"","questions":[{"q":"","choices":["","","",""],"answer":0,"explain":""}],"missions":[{"t":"","v":""}],"verses":[{"ref":"","text":""}],"cross":[{"word":"","clue":""}]}${sermonText ? `

설교:
"""
${sermonText}
"""` : ''}`;
}
function normVerses(arr) {
  return (Array.isArray(arr) ? arr : []).map(v => ({ ref: T(v && v.ref, 40), text: T(v && v.text, 140) })).filter(v => v.text.length >= 6).slice(0, 5);
}
function normMissions(arr) {
  const ms = (Array.isArray(arr) ? arr : []).map(m => ({ t: T(m && (m.t || m.text) || m, 60), v: T(m && m.v, 24) })).filter(m => m.t && m.t !== '[object Object]').slice(0, 7);
  if (ms.length === 6) ms.push({ t: '예배 드리고 말씀 퀴즈에 참여하기', v: '퀴즈 점수가 경험치로!' });
  return ms;
}
function normCross(arr) {
  const seen = new Set();
  return (Array.isArray(arr) ? arr : []).map(c => ({ word: String(c && c.word || '').replace(/\s+/g, ''), clue: T(c && c.clue, 60) }))
    .filter(c => /^[가-힣]{2,6}$/.test(c.word) && c.clue && !seen.has(c.word) && seen.add(c.word)).slice(0, 16);
}
// 받은 JSON을 정리하고, 빠진 부분을 알려 줌 (적용은 선생님이 확인 후)
function normWeek(o) {
  if (!o || typeof o !== 'object') throw new Error('형식이 맞지 않아요.');
  const w = {
    title: T(o.title, 40), passage: T(o.passage, 60),
    analysis: { title: T(o.title, 40), passage: T(o.passage, 60), summary: T(o.summary, 600), keyPoints: (o.keyPoints || []).map(x => T(x, 80)).filter(Boolean).slice(0, 5), characters: [], application: T(o.application, 120) },
    questions: ctx.validateQuestions(o.questions), missions: normMissions(o.missions), verses: normVerses(o.verses || (o.verse ? [o.verse] : [])), cross: normCross(o.cross),
  };
  // 예전 형식(말씀 친구 전용 quiz: {q,a,wrong})도 받기
  if (!w.questions.length && Array.isArray(o.quiz)) w.questions = ctx.validateQuestions(o.quiz.map(x => {
    const wrong = (x.wrong || []).slice(0, 3), pos = Math.floor(Math.random() * (wrong.length + 1));
    const choices = [...wrong]; choices.splice(pos, 0, x.a); return { q: x.q, choices, answer: pos, explain: '' };
  }));
  return w;
}
function parseJSON(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('응답에서 코드를 찾지 못했어요.');
  try { return JSON.parse(text.slice(a, b + 1)); } catch (_) { throw new Error('코드가 중간에 잘렸거나 형식이 달라요.'); }
}

// ── 그림 ────────────────────────────────────────────────
function serveArt(res, id, st) {
  const a = art()[id], x = a && a[st];
  if (!x) { res.writeHead(404); return res.end(); }
  const m = /^data:(image\/(?:png|webp|jpeg));base64,(.+)$/.exec(x.d);
  if (!m) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': m[1], 'cache-control': 'public, max-age=31536000, immutable' });
  res.end(Buffer.from(m[2], 'base64'));
}

// ── 아이용 API ───────────────────────────────────────────
async function handle(req, res, url, { json, readBody }) {
  const p = url.pathname;
  const artM = req.method === 'GET' && /^\/art\/(plant|bird|fish|human)\/([0-3])$/.exec(p);
  if (artM) { serveArt(res, artM[1], +artM[2]); return true; }
  if (!p.startsWith('/api/grow/')) return false;
  const a = p.slice('/api/grow/'.length);

  if (a === 'boot' && req.method === 'GET') { json(res, 200, { classes: classes(), art: artVersions() }); return true; }

  if (a === 'login' && req.method === 'POST') {
    const b = await readBody(req, 4000);
    const cls = String(b.cls || ''), name = cleanKidName(b.name), pin = String(b.pin || '');
    if (!classes().some(c => c.id === cls)) { json(res, 400, { error: '반을 골라 주세요.' }); return true; }
    if (!name) { json(res, 400, { error: '이름을 써 주세요.' }); return true; }
    if (!/^\d{4}$/.test(pin)) { json(res, 400, { error: '숫자 4자리를 써 주세요.' }); return true; }
    const k = findKid(cls, name);
    if (!k) { json(res, 200, { isNew: true }); return true; }
    const r = checkPin(k, pin);
    if (r.locked) { json(res, 429, { error: `여러 번 틀렸어요. ${r.locked}초 뒤에 다시 해 주세요.` }); return true; }
    if (!r.ok) { json(res, 401, { error: '숫자 4자리가 맞지 않아요. 기억이 안 나면 선생님께 말해 주세요.' }); return true; }
    json(res, 200, { token: issueToken(k) }); return true;
  }
  if (a === 'signup' && req.method === 'POST') {
    const b = await readBody(req, 4000);
    const cls = String(b.cls || ''), name = cleanKidName(b.name), pin = String(b.pin || ''), pet = T(b.pet, 8);
    if (!classes().some(c => c.id === cls) || !name || !/^\d{4}$/.test(pin)) { json(res, 400, { error: '반·이름·숫자 4자리를 확인해 주세요.' }); return true; }
    if (!CHAR_IDS.includes(b.char)) { json(res, 400, { error: '친구를 골라 주세요.' }); return true; }
    if (!pet) { json(res, 400, { error: '친구 이름을 지어 주세요.' }); return true; }
    if (findKid(cls, name)) { json(res, 409, { error: '같은 반에 같은 이름이 있어요. 이름 뒤에 글자를 붙여 주세요. (예: 지호B)' }); return true; }
    if (Object.keys(kids()).length >= 2000) { json(res, 507, { error: '등록 인원이 너무 많아요.' }); return true; }
    const salt = crypto.randomBytes(8).toString('hex');
    const k = { id: crypto.randomBytes(6).toString('hex'), name, cls, salt, pin: hashPin(pin, salt), char: b.char, pet, xp: 0,
      days: {}, gx: {}, quiz: {}, joined: today(), created: Date.now(), last: Date.now(), tokens: [] };
    kids()[k.id] = k;
    json(res, 200, { token: issueToken(k) }); return true;
  }

  const k = kidFromReq(req);
  if (!k) { json(res, 401, { error: 'login' }); return true; }

  if (a === 'me' && req.method === 'GET') { json(res, 200, { me: view(k), content: content(), art: artVersions(), classes: classes() }); return true; }
  if (a === 'mission' && req.method === 'POST') {
    const d = today();
    if (k.days[d] === 'ok') { json(res, 409, { error: '오늘 미션은 이미 했어요.' }); return true; }
    const streakBefore = streakOf(k, d), before = stageOf(k.xp), gain = 10 + (streakBefore >= 2 ? 5 : 0);
    k.days[d] = 'ok'; addXp(k, gain); prune(k);
    json(res, 200, { gain, levelUp: stageOf(k.xp) > before, me: view(k) }); return true;
  }
  if (a === 'game' && req.method === 'POST') {
    const b = await readBody(req, 2000), d = today();
    if (!GAME_IDS.includes(b.id)) { json(res, 400, { error: '알 수 없는 게임' }); return true; }
    if (k.gx[b.id] === d) { json(res, 200, { gain: 0, already: true, me: view(k) }); return true; }
    const gain = Math.max(0, Math.min(15, Math.round(Number(b.xp) || 0))), before = stageOf(k.xp);
    k.gx[b.id] = d; addXp(k, gain);
    json(res, 200, { gain, levelUp: stageOf(k.xp) > before, me: view(k) }); return true;
  }
  if (a === 'pet' && req.method === 'POST') {
    const b = await readBody(req, 2000), pet = T(b.pet, 8);
    if (!pet) { json(res, 400, { error: '이름을 써 주세요.' }); return true; }
    k.pet = pet; saveKids(); json(res, 200, { me: view(k) }); return true;
  }
  if (a === 'rank' && req.method === 'GET') { json(res, 200, ranking(k)); return true; }
  if (a === 'logout' && req.method === 'POST') {
    const t = req.headers['x-kid']; k.tokens = (k.tokens || []).filter(x => x !== t); tokenIndex.delete(t); saveKids();
    json(res, 200, { ok: true }); return true;
  }
  json(res, 404, { error: 'unknown' }); return true;
}

// ── 선생님용 API (/api/admin/grow/...) ───────────────────────
async function handleAdmin(action, body, res, { json, setWeek, setQuiz, apiKey, claude }) {
  if (action === 'data') {
    const d = today(), mon = addDays(d, -weekIdx(d));
    const list = Object.values(kids()).map(k => ({
      id: k.id, name: k.name, cls: k.cls, char: k.char, pet: k.pet, xp: k.xp, stage: stageOf(k.xp),
      week: Array.from({ length: 7 }, (_, i) => k.days[addDays(mon, i)] === 'ok' ? 1 : 0).reduce((s, x) => s + x, 0),
      streak: streakOf(k, d), last: k.last, joined: k.joined,
    })).sort((a, b) => a.cls.localeCompare(b.cls) || a.name.localeCompare(b.name, 'ko'));
    return json(res, 200, { classes: classes(), kids: list, pack: pack(), art: artVersions(), quiz: ctx.getQuiz(), hasApiKey: !!apiKey, today: d, day: weekIdx(d) });
  }
  if (action === 'classes') {
    const incoming = (Array.isArray(body.classes) ? body.classes : []).map(c => ({ id: /^[a-z0-9]{1,12}$/.test(c.id || '') ? c.id : 'c' + crypto.randomBytes(3).toString('hex'), name: T(c.name, 12) })).filter(c => c.name).slice(0, 30);
    if (!incoming.length) return json(res, 400, { error: '반을 하나 이상 남겨 주세요.' });
    const used = new Set(Object.values(kids()).map(k => k.cls));
    const removed = classes().filter(c => !incoming.some(n => n.id === c.id) && used.has(c.id));
    if (removed.length) return json(res, 409, { error: `‘${removed.map(c => c.name).join(', ')}’에 아이들이 있어서 지울 수 없어요. 먼저 아이들의 반을 옮겨 주세요.` });
    store.set('classes', incoming); return json(res, 200, { classes: incoming });
  }
  if (action === 'kid') {
    const k = kids()[body.id];
    if (!k) return json(res, 404, { error: '없는 아이예요.' });
    if (body.delete) { for (const t of k.tokens || []) tokenIndex.delete(t); delete kids()[k.id]; saveKids(); return json(res, 200, { ok: true }); }
    if (body.cls) {
      if (!classes().some(c => c.id === body.cls)) return json(res, 400, { error: '없는 반이에요.' });
      if (body.cls !== k.cls && findKid(body.cls, k.name)) return json(res, 409, { error: '옮길 반에 같은 이름이 있어요.' });
      k.cls = body.cls;
    }
    if (body.pin != null) {
      if (!/^\d{4}$/.test(String(body.pin))) return json(res, 400, { error: '숫자 4자리로 정해 주세요.' });
      k.salt = crypto.randomBytes(8).toString('hex'); k.pin = hashPin(body.pin, k.salt); fails.delete(k.id);
    }
    if (body.name != null) {
      const n = cleanKidName(body.name);
      if (!n) return json(res, 400, { error: '이름을 써 주세요.' });
      if (n !== k.name && findKid(k.cls, n)) return json(res, 409, { error: '같은 반에 같은 이름이 있어요.' });
      k.name = n;
    }
    saveKids(); return json(res, 200, { ok: true });
  }
  if (action === 'verses') {
    const v = normVerses(body.verses);
    if (!v.length) return json(res, 400, { error: '구절을 하나 이상 적어 주세요.' });
    store.set('pack', Object.assign({}, pack(), { verses: v })); return json(res, 200, { ok: true, verses: v });
  }
  if (action === 'prompt') return json(res, 200, { prompt: weekPrompt(T(body.text, 80000) || '(여기에 설교문을 붙여 넣으세요)') });
  if (action === 'parse') { // Claude 채팅에서 받은 코드
    return json(res, 200, { week: normWeek(parseJSON(String(body.code || ''))) });
  }
  if (action === 'analyze') {
    if (!apiKey) return json(res, 400, { error: 'no_key' });
    const text = T(body.text, 80000), pdf = typeof body.pdf === 'string' && body.pdf.length > 100 ? body.pdf : '';
    if (!pdf && text.length < 50) return json(res, 400, { error: '설교 내용을 조금 더 길게 넣어 주세요.' });
    const content = [];
    if (pdf) content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf } });
    content.push({ type: 'text', text: weekPrompt(pdf ? '' : text) });
    return json(res, 200, { week: normWeek(parseJSON(await claude(content))) });
  }
  if (action === 'apply') { // 선생님이 확인한 이번 주 내용 적용
    const ms = normMissions(body.missions), vs = normVerses(body.verses), cr = normCross(body.cross);
    const qs = ctx.validateQuestions(body.questions);
    if (ms.length !== 7) return json(res, 400, { error: '미션이 7개 있어야 해요.' });
    if (!vs.length) return json(res, 400, { error: '말씀 퍼즐 구절이 하나 이상 있어야 해요.' });
    if (cr.length < 6) return json(res, 400, { error: '가로세로 낱말이 6개 이상 있어야 해요.' });
    if (qs.length < 3) return json(res, 400, { error: '퀴즈 문제가 3개 이상 있어야 해요.' });
    const r = setWeek({ title: T(body.title, 40) || '오늘의 말씀 퀴즈', analysis: body.analysis, questions: qs });
    if (r && r.error) return json(res, 409, r);
    store.set('pack', { title: T(body.title, 40) || '이번 주 말씀', passage: T(body.passage, 60), verses: vs, missions: ms, cross: cr, updated: Date.now() });
    return json(res, 200, { ok: true });
  }
  if (action === 'export') {
    const out = {}; for (const k of ['classes', 'kids', 'pack', 'art', 'quiz']) { const v = store.get(k); if (v !== undefined) out[k] = v; }
    return json(res, 200, { app: 'malsseum-friend', at: new Date().toISOString(), data: out });
  }
  if (action === 'import') {
    const d = body && body.data;
    if (!d || body.app !== 'malsseum-friend' || typeof d.kids !== 'object') return json(res, 400, { error: '말씀 친구 백업 파일이 아니에요.' });
    for (const k of ['classes', 'kids', 'pack', 'art', 'quiz']) if (d[k] !== undefined) store.set(k, d[k]);
    init(ctx); if (d.quiz && setQuiz) setQuiz(d.quiz);
    return json(res, 200, { ok: true, kids: Object.keys(d.kids).length });
  }
  if (action === 'art') {
    if (!CHAR_IDS.includes(body.id) || !(body.st >= 0 && body.st <= 3)) return json(res, 400, { error: '잘못된 요청' });
    const a = Object.assign({}, art()), row = (a[body.id] || [null, null, null, null]).slice();
    if (body.data == null) row[body.st] = null;
    else {
      if (!/^data:image\/(png|webp|jpeg);base64,/.test(body.data) || body.data.length > 600000) return json(res, 400, { error: '그림이 너무 크거나 형식이 달라요.' });
      row[body.st] = { d: body.data, v: crypto.randomBytes(4).toString('hex') };
    }
    a[body.id] = row; store.set('art', a);
    return json(res, 200, { art: artVersions() });
  }
  return json(res, 404, { error: 'unknown' });
}

module.exports = { init, handle, handleAdmin, awardQuiz, kidFromToken, today, weekIdx, addDays, view, DEFAULT_PACK, DEFAULT_QUIZ };
