// 말씀 퀴즈 서버 — 외부 라이브러리 없이 Node.js(18 이상)만으로 실행됩니다.
// 실행: node server.js   (설정은 README.md 참고)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const store = require('./store');
const grow = require('./grow');

// ── .env 읽기 (있으면) ────────────────────────────────────
try {
  const envText = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch (_) { /* .env 없음 */ }
// api-key.txt 에 키만 붙여 넣어도 되도록 (Finder에서 보이는 일반 파일)
if (!process.env.ANTHROPIC_API_KEY) {
  try {
    const k = fs.readFileSync(path.join(__dirname, 'api-key.txt'), 'utf8').match(/sk-ant-[A-Za-z0-9_\-]+/);
    if (k) process.env.ANTHROPIC_API_KEY = k[0];
  } catch (_) { /* 파일 없음 */ }
}

const PORT = Number(process.env.PORT || 3000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || process.env.HOST_KEY || crypto.randomBytes(3).toString('hex');
const API_KEY = process.env.ANTHROPIC_API_KEY || '';
const API_URL = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const DATA_DIR = path.join(__dirname, 'data');
const QUIZ_FILE = path.join(DATA_DIR, 'quiz.json');
const PUBLIC_DIR = fs.existsSync(path.join(__dirname, 'public')) ? path.join(__dirname, 'public') : __dirname; // GitHub에 한 폴더로 올려도 동작

// ── 퀴즈 데이터 ───────────────────────────────────────────
const SAMPLE_QUIZ = {
  title: '연습 퀴즈',
  analysis: null,
  questions: [
    { q: '다윗이 골리앗과 싸울 때 가지고 간 것은?', choices: ['긴 칼', '물맷돌', '활과 화살', '방패'], answer: 1, explain: '다윗은 시냇가의 매끄러운 돌 다섯 개와 물매를 가지고 나갔어요.' },
    { q: '노아가 하나님 말씀에 따라 만든 것은?', choices: ['성전', '방주', '탑', '배 두 척'], answer: 1, explain: '노아는 하나님 말씀대로 방주를 지었어요.' },
    { q: '예수님이 태어나신 마을은?', choices: ['나사렛', '예루살렘', '베들레헴', '가버나움'], answer: 2, explain: '예수님은 다윗의 동네 베들레헴에서 태어나셨어요.' },
  ],
};
let quiz = SAMPLE_QUIZ, usingSample = true; // 서버 시작 때 저장소에서 읽음

function loadQuiz() {
  try {
    let d = store.get('quiz');
    if (!d) { try { d = JSON.parse(fs.readFileSync(QUIZ_FILE, 'utf8')); } catch (_) {} } // 예전 버전 파일
    const qs = validateQuestions(d && d.questions);
    if (qs.length) return { title: cleanText(d.title, 40) || '오늘의 말씀 퀴즈', analysis: cleanAnalysis(d.analysis), questions: qs };
  } catch (_) {}
  return SAMPLE_QUIZ;
}
function saveQuiz() { store.set('quiz', quiz); }
const cleanText = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
function validateQuestions(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const it of arr) {
    if (!it || typeof it !== 'object') continue;
    const q = cleanText(it.q || it.question, 200);
    const raw = Array.isArray(it.choices || it.options) ? (it.choices || it.options) : [];
    const choices = raw.map(c => cleanText(c, 80));
    const answer = Number(it.answer);
    if (!q || choices.length < 2 || choices.length > 4 || choices.some(c => !c)) continue;
    if (!Number.isInteger(answer) || answer < 0 || answer >= choices.length) continue;
    out.push({ q, choices, answer, explain: cleanText(it.explain, 160) });
  }
  return out.slice(0, 30);
}
function cleanAnalysis(a) {
  if (!a || typeof a !== 'object') return null;
  const list = (v, n, m) => (Array.isArray(v) ? v : []).map(x => cleanText(x, m)).filter(Boolean).slice(0, n);
  return {
    title: cleanText(a.title, 40), passage: cleanText(a.passage, 60), summary: cleanText(a.summary, 600),
    keyPoints: list(a.keyPoints, 5, 80), characters: list(a.characters, 6, 40), application: cleanText(a.application, 120),
  };
}

// ── 게임 상태 ─────────────────────────────────────────────
const defaultSettings = () => ({
  mode: 'speed',              // 'speed' = 5초 스피드, 'rank' = 10초 순위 보너스
  speedLimit: 5,
  rankLimit: 10,
  readySec: 4,                // 보기가 열리기 전에 문제를 읽는 시간
  autoAdvance: true,          // 시간이 끝나면 자동으로 정답 → 순위 → 다음 문제
  revealSec: 3,               // 자동 진행: 정답 화면 시간(0이면 바로 순위)
  boardSec: 3,                // 자동 진행: 순위 화면 시간
  speedPoints: 1000,
  tiers: [{ pct: 10, pts: 1000 }, { pct: 30, pts: 800 }, { pct: 60, pts: 600 }, { pct: 100, pts: 400 }],
});
const game = {
  phase: 'lobby',             // lobby | ready | question | reveal | board | final
  settings: defaultSettings(),
  qIndex: -1, qStart: 0, limitMs: 0, timer: null, phaseEnd: 0, phaseMs: 0,
  players: new Map(),         // pid -> { name, score, streak, last }
  answers: new Map(),         // pid -> { choice, ms }
  revealStats: null,
};
const questions = () => quiz.questions;
const currentQ = () => quiz.questions[game.qIndex] || null;

// ── 실시간 전송 (롱폴링: 어떤 서버·프록시에서도 동작) ────────
let version = 1;
const waiters = new Set();
function respondState(w) {
  clearTimeout(w.timer); waiters.delete(w);
  try { json(w.res, 200, { v: version, state: w.isAdmin ? adminState() : w.isScreen ? screenState() : playerState(w.pid) }); } catch (_) {}
}
function broadcast() { version++; for (const w of [...waiters]) respondState(w); }

function leaderboard() {
  return [...game.players.entries()]
    .map(([pid, p]) => ({ pid, name: p.name, score: p.score, last: p.last ? p.last.points : 0 }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'ko'));
}
function rankOf(pid) {
  const lb = leaderboard(); const idx = lb.findIndex(x => x.pid === pid);
  if (idx < 0) return null;
  let rank = idx + 1;
  while (rank > 1 && lb[rank - 2].score === lb[idx].score) rank--;
  return rank;
}
function endsIn() {
  if (game.phase === 'ready') return Math.max(0, game.qStart - Date.now());
  if (game.phase === 'question') return Math.max(0, game.qStart + game.limitMs - Date.now());
  if ((game.phase === 'reveal' || game.phase === 'board') && game.phaseEnd) return Math.max(0, game.phaseEnd - Date.now());
  return 0;
}
function adminState() {
  const q = currentQ();
  const showQ = ['ready', 'question', 'reveal'].includes(game.phase) && q;
  return {
    role: 'admin', phase: game.phase, settings: game.settings,
    quiz, usingSample, qIndex: game.qIndex, total: questions().length,
    endsIn: endsIn(), limitMs: game.limitMs, phaseMs: game.phaseMs,
    question: showQ ? { q: q.q, choices: q.choices, answer: game.phase === 'reveal' ? q.answer : null, explain: game.phase === 'reveal' ? q.explain : '' } : null,
    answered: game.answers.size,
    players: leaderboard(),
    revealStats: game.phase === 'reveal' ? game.revealStats : null,
    hasApiKey: !!API_KEY, lanUrls: lanUrls(), publicUrl,
  };
}
// 발표 화면(/screen): 보기 전용 — 비밀번호·설정·참가자 id 없이 진행 화면에 필요한 것만
function screenState() {
  const a = adminState();
  return {
    role: 'screen', phase: a.phase, quiz: { title: quiz.title, questions: [] }, usingSample: false,
    settings: { mode: a.settings.mode, speedLimit: a.settings.speedLimit, rankLimit: a.settings.rankLimit, autoAdvance: a.settings.autoAdvance },
    qIndex: a.qIndex, total: a.total, endsIn: a.endsIn, limitMs: a.limitMs, phaseMs: a.phaseMs,
    question: a.question, answered: a.answered,
    players: a.players.map(p => ({ name: p.name, score: p.score, last: p.last })),
    revealStats: a.revealStats, hasApiKey: true, lanUrls: a.lanUrls, publicUrl: a.publicUrl,
  };
}
function playerState(pid) {
  const p = game.players.get(pid);
  if (!p) return { role: 'player', phase: 'gone' };
  const q = currentQ(); const mine = game.answers.get(pid);
  const st = {
    role: 'player', phase: game.phase, title: quiz.title, name: p.name, score: p.score, rank: rankOf(pid),
    playerCount: game.players.size, qIndex: game.qIndex, total: questions().length,
    endsIn: endsIn(), limitMs: game.limitMs, phaseMs: game.phaseMs, mode: game.settings.mode,
  };
  if (['ready', 'question'].includes(game.phase) && q) { st.question = { q: q.q, choices: q.choices }; st.myChoice = mine ? mine.choice : null; }
  if (game.phase === 'reveal' && q) { st.question = { q: q.q, choices: q.choices, answer: q.answer, explain: q.explain }; st.result = p.last || { correct: false, points: 0, choice: null }; }
  if (game.phase === 'final') { st.top = leaderboard().slice(0, 3).map(x => ({ name: x.name, score: x.score })); st.xpGain = p.xpGain || 0; st.linked = !!p.kid; }
  return st;
}

// ── 게임 진행 ─────────────────────────────────────────────
function clearTimer() { if (game.timer) { clearTimeout(game.timer); game.timer = null; } game.phaseEnd = 0; game.phaseMs = 0; }
// 자동 진행: 정해진 시간 뒤에 다음 단계로
function autoNext(sec) {
  if (!game.settings.autoAdvance) return;
  game.phaseMs = sec * 1000; game.phaseEnd = Date.now() + game.phaseMs;
  game.timer = setTimeout(() => { game.timer = null; nextStep(); }, game.phaseMs);
}
function startQuestion(index) {
  clearTimer();
  game.qIndex = index; game.answers = new Map(); game.revealStats = null;
  for (const p of game.players.values()) p.last = null;
  const s = game.settings;
  game.limitMs = (s.mode === 'rank' ? s.rankLimit : s.speedLimit) * 1000;
  game.phase = 'ready';
  game.qStart = Date.now() + s.readySec * 1000;
  game.timer = setTimeout(() => {
    game.phase = 'question'; game.qStart = Date.now();
    game.timer = setTimeout(reveal, game.limitMs + 400); // 네트워크 지연 여유 0.4초
    broadcast();
  }, s.readySec * 1000);
  broadcast();
}
function reveal() {
  clearTimer();
  if (game.phase !== 'question') return;
  const q = currentQ(); const s = game.settings;
  const counts = q.choices.map(() => 0);
  for (const a of game.answers.values()) if (counts[a.choice] !== undefined) counts[a.choice]++;
  const correct = [...game.answers.entries()].filter(([, a]) => a.choice === q.answer).sort((a, b) => a[1].ms - b[1].ms);
  const total = Math.max(1, game.players.size);
  const pointsFor = new Map();
  if (s.mode === 'speed') for (const [pid] of correct) pointsFor.set(pid, s.speedPoints);
  else {
    const tiers = [...s.tiers].sort((a, b) => a.pct - b.pct);
    correct.forEach(([pid], i) => {
      let pts = tiers.length ? tiers[tiers.length - 1].pts : 0;
      for (const t of tiers) if (i + 1 <= Math.ceil(total * t.pct / 100)) { pts = t.pts; break; }
      pointsFor.set(pid, pts);
    });
  }
  for (const [pid, p] of game.players) {
    const a = game.answers.get(pid);
    const ok = !!a && a.choice === q.answer;
    const pts = pointsFor.get(pid) || 0;
    p.score += pts;
    p.streak = ok ? (p.streak || 0) + 1 : 0;
    if (ok) p.correct = (p.correct || 0) + 1;
    p.last = { correct: ok, points: pts, ms: a ? a.ms : null, choice: a ? a.choice : null, streak: p.streak,
      order: ok ? correct.findIndex(([id]) => id === pid) + 1 : null };
  }
  game.revealStats = {
    counts, correctCount: correct.length,
    fastest: correct.slice(0, 3).map(([pid, a]) => ({ name: game.players.get(pid)?.name || '?', sec: (a.ms / 1000).toFixed(2) })),
  };
  game.phase = 'reveal';
  if (s.autoAdvance && s.revealSec <= 0) { nextStep(); return; } // 정답 화면 없이 바로 순위로
  autoNext(s.revealSec);
  broadcast();
}
function nextStep() {
  if (game.phase === 'lobby' || game.phase === 'final') return;
  if (game.phase === 'reveal' || game.phase === 'board') clearTimer();
  if (game.phase === 'ready' || game.phase === 'question') {
    if (game.phase === 'ready') { clearTimer(); game.phase = 'question'; game.qStart = Date.now(); }
    reveal(); return;
  }
  if (game.phase === 'reveal') {
    game.phase = game.qIndex >= questions().length - 1 ? 'final' : 'board';
    if (game.phase === 'board') autoNext(game.settings.boardSec);
    if (game.phase === 'final') awardAll();
    broadcast(); return;
  }
  if (game.phase === 'board') startQuestion(game.qIndex + 1);
}
// 퀴즈가 끝나면 말씀 친구 경험치로 (로그인한 아이만, 하루 한 번)
function awardAll() {
  if (usingSample) return;
  for (const p of game.players.values()) if (p.kid) p.xpGain = grow.awardQuiz(p.kid, p.correct || 0, questions().length);
}
function resetGame(keepPlayers) {
  clearTimer();
  game.phase = 'lobby'; game.qIndex = -1; game.answers = new Map(); game.revealStats = null;
  if (keepPlayers) for (const p of game.players.values()) { p.score = 0; p.last = null; p.streak = 0; p.correct = 0; p.xpGain = 0; }
  else game.players = new Map();
  broadcast();
}

// ── Claude 설교 분석 + 문제 만들기 ─────────────────────────
function buildPrompt(count, level, sermonText) {
  return `당신은 교회 ${level || '초등부(소년부) 어린이'}를 위한 설교 분석가이자 퀴즈 출제자입니다.
${sermonText ? '아래' : '첨부한'} 설교를 꼼꼼히 분석한 뒤, 설교를 들은 아이들이 풀 4지선다 퀴즈 ${count}문제를 만들어 주세요.

[분석]
- title: 설교 제목 (원고에 없으면 핵심을 담아 15자 이내로 지어 주세요)
- passage: 성경 본문 (예: "사무엘상 17:41-49"), 없으면 ""
- summary: 아이들 눈높이로 쓴 3문장 요약
- keyPoints: 핵심 메시지 3개 (각 30자 이내)
- characters: 나오는 인물·사건 (최대 5개, 짧게)
- application: 이번 주에 실천할 한 가지 (40자 이내)

[문제 규칙]
- 설교에 실제로 나온 내용만 문제로 내세요. 본문 사실·사건 약 40%, 핵심 메시지 약 40%, 삶의 적용 약 20%.
- 휴대폰으로 5~10초 안에 읽고 풀 수 있게 문제는 40자 이내, 보기는 각각 15자 이내로 짧고 쉽게.
- 보기 4개 중 정답은 하나, 오답도 그럴듯하게. 정답 위치(answer)는 골고루 섞으세요.
- 쉬운 문제부터 시작해 뒤로 갈수록 조금씩 생각하게 하세요.
- explain: 정답 해설 한 문장 (40자 이내, 설교 속 근거).
- answer는 정답 보기의 번호이며 0부터 셉니다(첫 번째 보기 = 0).

반드시 아래 형식의 JSON만 출력하세요. 다른 글은 쓰지 마세요.
{"title":"","passage":"","summary":"","keyPoints":["","",""],"characters":[""],"application":"","questions":[{"q":"","choices":["","","",""],"answer":0,"explain":""}]}${sermonText ? `

설교:
"""
${sermonText}
"""` : ''}`;
}
function parseResult(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  let obj = null;
  if (a >= 0 && b > a) { try { obj = JSON.parse(text.slice(a, b + 1)); } catch (_) {} }
  if (!obj || !Array.isArray(obj.questions)) { // 배열만 온 경우
    const s = text.indexOf('['), e = text.lastIndexOf(']');
    if (s >= 0 && e > s) obj = { questions: JSON.parse(text.slice(s, e + 1)) };
  }
  if (!obj) throw new Error('응답을 읽지 못했어요. 다시 시도해 주세요.');
  const qs = validateQuestions(obj.questions);
  if (!qs.length) throw new Error('만들어진 문제 형식이 올바르지 않아요. 다시 시도해 주세요.');
  return { analysis: cleanAnalysis(obj), questions: qs };
}
async function claude(content) {
  const res = await fetch(`${API_URL}/v1/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: MODEL, max_tokens: 12000, messages: [{ role: 'user', content }] }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body.error && body.error.message) || `Claude API 오류 (${res.status})`);
  return (body.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
}
async function analyzeWithClaude({ text, pdf, count, level }) {
  const content = [];
  if (pdf) content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf } });
  content.push({ type: 'text', text: buildPrompt(count, level, pdf ? '' : text) });
  return parseResult(await claude(content));
}

// ── 인터넷 주소 (Cloudflare 터널: bin/cloudflared 가 있으면 자동으로) ──
let publicUrl = (process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || '').replace(/\/$/, '');
function startTunnel() {
  if (process.env.NO_TUNNEL || process.env.RENDER) return;
  const local = path.join(__dirname, 'bin', process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  const exe = fs.existsSync(local) ? local : 'cloudflared';
  let failed = false, cp;
  try { cp = spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (_) { return; }
  cp.on('error', () => { failed = true; });
  const onData = d => {
    const m = String(d).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m && m[0] !== publicUrl) {
      publicUrl = m[0];
      console.log(`\n  🌐 인터넷 접속 주소 (아무 와이파이·데이터 OK): ${publicUrl}\n`);
      broadcast();
    }
  };
  cp.stdout.on('data', onData); cp.stderr.on('data', onData);
  cp.on('exit', () => { publicUrl = ''; broadcast(); if (!failed) setTimeout(startTunnel, 5000); });
  const stop = () => { try { cp.kill(); } catch (_) {} };
  process.once('exit', stop);
}

// ── HTTP ──────────────────────────────────────────────────
function lanUrls() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const n of list || []) if (n.family === 'IPv4' && !n.internal) out.push(`http://${n.address}:${PORT}`);
  return out;
}
function json(res, code, data) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(Object.assign(new Error('파일이 너무 커요. (최대 약 15MB)'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(new Error('잘못된 요청이에요.')); } });
    req.on('error', reject);
  });
}
function serveFile(res, file) {
  fs.readFile(path.join(PUBLIC_DIR, file), (err, buf) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(buf);
  });
}
function cleanName(raw) {
  const name = String(raw || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
  if (!name) return '';
  const taken = new Set([...game.players.values()].map(p => p.name));
  if (!taken.has(name)) return name;
  for (let i = 2; ; i++) if (!taken.has(`${name}${i}`)) return `${name}${i}`;
}
const toNum = (v, min, max, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d; };
const isAdmin = req => req.headers['x-admin-key'] === ADMIN_PASSWORD;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (req.method === 'GET' && (p === '/' || p === '/app')) return serveFile(res, 'app.html');
    if (req.method === 'GET' && p === '/play') return serveFile(res, 'play.html');
    if (req.method === 'GET' && (p === '/admin' || p === '/host' || p === '/screen')) return serveFile(res, 'admin.html');
    if (req.method === 'GET' && p === '/teacher') return serveFile(res, 'teacher.html');
    const STATIC = { '/manifest.json': 'application/manifest+json', '/icon.svg': 'image/svg+xml', '/icon.png': 'image/png' };
    if (req.method === 'GET' && STATIC[p]) return fs.readFile(path.join(PUBLIC_DIR, p.slice(1)), (e, buf) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': STATIC[p], 'cache-control': 'public, max-age=86400' }); res.end(buf); });
    if (req.method === 'GET' && p === '/healthz') return json(res, 200, { ok: true, store: store.useCloud ? 'supabase' : 'file' });
    if (await grow.handle(req, res, url, { json, readBody })) return;

    if (req.method === 'GET' && p === '/api/state') {
      const w = { res, isAdmin: isAdmin(req), isScreen: url.searchParams.get('view') === 'screen', pid: url.searchParams.get('pid') || '', timer: null };
      if (Number(url.searchParams.get('v')) !== version) return respondState(w);
      w.timer = setTimeout(() => respondState(w), 25000);
      waiters.add(w);
      req.on('close', () => { clearTimeout(w.timer); waiters.delete(w); });
      return;
    }
    if (req.method === 'POST' && p === '/api/join') {
      const body = await readBody(req, 2000);
      const name = cleanName(body.name);
      if (!name) return json(res, 400, { error: '이름을 입력해 주세요.' });
      const pid = crypto.randomBytes(8).toString('hex');
      const kid = grow.kidFromToken(String(body.kid || '')) ? String(body.kid) : '';
      game.players.set(pid, { name, score: 0, streak: 0, last: null, kid, correct: 0 });
      broadcast();
      return json(res, 200, { pid, name });
    }
    if (req.method === 'POST' && p === '/api/answer') {
      const body = await readBody(req, 2000);
      if (!game.players.has(body.pid)) return json(res, 404, { error: '참가 정보가 없어요.' });
      if (game.phase !== 'question') return json(res, 409, { error: '지금은 답할 수 없어요.' });
      if (game.answers.has(body.pid)) return json(res, 409, { error: '이미 답했어요.' });
      const choice = Number(body.choice);
      if (!Number.isInteger(choice) || choice < 0 || choice >= currentQ().choices.length) return json(res, 400, { error: '잘못된 보기예요.' });
      const ms = Date.now() - game.qStart;
      if (ms > game.limitMs + 400) return json(res, 409, { error: '시간이 지났어요.' });
      game.answers.set(body.pid, { choice, ms: Math.min(ms, game.limitMs) });
      if (game.answers.size >= game.players.size) reveal(); else broadcast();
      return json(res, 200, { ok: true });
    }

    // ── 관리자 전용 ──
    if (p === '/api/admin/login' && req.method === 'POST') {
      const body = await readBody(req, 2000);
      return body.password === ADMIN_PASSWORD ? json(res, 200, { ok: true }) : json(res, 403, { error: '비밀번호가 맞지 않아요.' });
    }
    if (p.startsWith('/api/admin/')) {
      if (!isAdmin(req)) return json(res, 403, { error: '관리자 로그인이 필요해요.' });
      const body = req.method === 'POST' ? await readBody(req, 16 * 1024 * 1024) : {};
      const action = p.slice('/api/admin/'.length);

      if (action === 'analyze') {
        const text = cleanText(body.text, 80000);
        const pdf = typeof body.pdf === 'string' && body.pdf.length > 100 ? body.pdf : '';
        if (!pdf && text.length < 50) return json(res, 400, { error: '설교 내용을 조금 더 길게 넣어 주세요.' });
        if (!API_KEY) return json(res, 400, { error: 'no_key' });
        const r = await analyzeWithClaude({ text, pdf, count: toNum(body.count, 3, 20, 10), level: cleanText(body.level, 30) });
        return json(res, 200, r);
      }
      if (action === 'prompt') return json(res, 200, { prompt: buildPrompt(toNum(body.count, 3, 20, 10), cleanText(body.level, 30), cleanText(body.text, 80000) || '(여기에 설교문을 붙여 넣으세요)') });
      if (action === 'quiz') {
        if (game.phase !== 'lobby') return json(res, 409, { error: '게임 중에는 문제를 바꿀 수 없어요.' });
        const qs = validateQuestions(body.questions);
        if (!qs.length) return json(res, 400, { error: '올바른 문제가 없어요. 문제와 보기를 확인해 주세요.' });
        quiz = { title: cleanText(body.title, 40) || '오늘의 말씀 퀴즈', analysis: cleanAnalysis(body.analysis), questions: qs };
        usingSample = false; saveQuiz(); broadcast();
        return json(res, 200, { ok: true, count: qs.length });
      }
      if (action === 'settings') {
        if (game.phase !== 'lobby') return json(res, 409, { error: '게임 중에는 설정을 바꿀 수 없어요.' });
        const s = game.settings;
        if (body.mode === 'speed' || body.mode === 'rank') s.mode = body.mode;
        s.speedLimit = toNum(body.speedLimit, 3, 60, s.speedLimit);
        s.rankLimit = toNum(body.rankLimit, 3, 60, s.rankLimit);
        s.readySec = toNum(body.readySec, 0, 15, s.readySec);
        if (typeof body.autoAdvance === 'boolean') s.autoAdvance = body.autoAdvance;
        s.revealSec = toNum(body.revealSec, 0, 30, s.revealSec);
        s.boardSec = toNum(body.boardSec, 1, 30, s.boardSec);
        s.speedPoints = toNum(body.speedPoints, 0, 10000, s.speedPoints);
        if (Array.isArray(body.tiers)) {
          const t = body.tiers.map(x => ({ pct: toNum(x.pct, 1, 100, 100), pts: toNum(x.pts, 0, 10000, 0) })).sort((a, b) => a.pct - b.pct).slice(0, 8);
          if (t.length) { if (t[t.length - 1].pct !== 100) t.push({ pct: 100, pts: 0 }); s.tiers = t; }
        }
        broadcast();
        return json(res, 200, { ok: true, settings: s });
      }
      if (action === 'start') {
        if (!questions().length) return json(res, 400, { error: '문제가 없어요.' });
        if (!game.players.size) return json(res, 400, { error: '아직 참가한 친구가 없어요.' });
        for (const pl of game.players.values()) { pl.score = 0; pl.last = null; pl.streak = 0; pl.correct = 0; pl.xpGain = 0; }
        startQuestion(0);
        return json(res, 200, { ok: true });
      }
      if (action === 'next') { nextStep(); return json(res, 200, { ok: true }); }
      if (action.startsWith('grow/')) return grow.handleAdmin(action.slice(5), body, res, { json, apiKey: API_KEY, claude, setWeek, setQuiz: q => { if (game.phase === 'lobby') { quiz = loadQuiz(); usingSample = quiz === SAMPLE_QUIZ; broadcast(); } } });
      if (action === 'reset') { resetGame(body.keepPlayers !== false); return json(res, 200, { ok: true }); }
      if (action === 'kick') {
        game.players.delete(body.pid); game.answers.delete(body.pid);
        if (game.phase === 'question' && game.players.size && game.answers.size >= game.players.size) reveal(); else broadcast();
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'unknown' });
    }
    res.writeHead(404); res.end('Not found');
  } catch (e) {
    console.error(e.message);
    if (!res.headersSent) json(res, e.code === 413 ? 413 : 500, { error: e.message || '서버 오류' });
  }
});

function setWeek(q) {
  if (game.phase !== 'lobby') return { error: '퀴즈 진행 중에는 바꿀 수 없어요. 퀴즈를 끝내고(처음으로) 다시 적용해 주세요.' };
  quiz = { title: cleanText(q.title, 40) || '오늘의 말씀 퀴즈', analysis: cleanAnalysis(q.analysis), questions: q.questions };
  usingSample = false; saveQuiz(); broadcast();
  return null;
}
['SIGINT', 'SIGTERM'].forEach(sig => process.on(sig, async () => { try { await store.close(); } catch (_) {} process.exit(0); }));

store.load().then(() => {
  quiz = loadQuiz(); usingSample = quiz === SAMPLE_QUIZ;
  if (usingSample && !store.get('quiz')) { quiz = grow.DEFAULT_QUIZ; usingSample = false; }
  grow.init({ getQuiz: () => quiz, validateQuestions });
  server.listen(PORT, '0.0.0.0', onListen);
}).catch(e => { console.error('\n  ❌ 저장소를 읽지 못했어요:', e.message, '\n  SUPABASE_URL / SUPABASE_KEY 를 확인해 주세요.\n'); process.exit(1); });

function onListen() {
  const ext = process.env.RENDER_EXTERNAL_URL;
  const urls = lanUrls();
  console.log('\n  📖 말씀 퀴즈 서버가 시작되었어요!\n');
  console.log(`  ▶ 관리자 모드:  ${ext || `http://localhost:${PORT}`}/admin`);
  console.log(`  ▶ 발표 화면(보기 전용): ${ext || `http://localhost:${PORT}`}/screen`);
  console.log(`  ▶ 관리자 비밀번호: ${process.env.ADMIN_PASSWORD || process.env.HOST_KEY ? '(설정한 비밀번호)' : ADMIN_PASSWORD + '   ← 실행할 때마다 바뀌어요. .env에 ADMIN_PASSWORD를 넣으면 고정돼요'}`);
  console.log(`  ▶ 아이들 접속:  ${ext || (urls.length ? urls.join('   ') + '  (같은 와이파이)' : `http://localhost:${PORT}`)}`);
  console.log(`  ▶ Claude 자동 분석: ${API_KEY ? '켜짐 (' + MODEL + ')' : '꺼짐 — 폴더의 api-key.txt에 키를 붙여 넣고 다시 켜면 켜져요'}`);
  console.log(`  ▶ 말씀 친구(아이 앱): ${ext || `http://localhost:${PORT}`}/   선생님 관리: /teacher`);
  console.log(`  ▶ 저장소: ${store.useCloud ? 'Supabase (클라우드)' : 'data 폴더 (이 컴퓨터)'}`);
  console.log('\n  종료하려면 Ctrl + C\n');
  startTunnel();
}
