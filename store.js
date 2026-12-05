// 데이터 저장소 — Supabase(무료 클라우드 DB)가 설정되어 있으면 거기에, 없으면 data 폴더의 파일에 저장합니다.
// Supabase 테이블 (SQL 편집기에서 한 번 실행):
//   create table if not exists app_state (key text primary key, value jsonb not null, updated_at timestamptz default now());
//   alter table app_state enable row level security;   -- 외부에서 직접 읽지 못하게 (서버는 service_role 키로 접근)
'use strict';
const fs = require('fs');
const path = require('path');

const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SB_KEY = (process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').replace(/\s+/g, '');
const DATA_DIR = path.join(__dirname, 'data');
const useCloud = !!(SB_URL && SB_KEY);

const mem = {};            // key -> value (항상 메모리에 전부 들고 있음: 소년부 규모면 충분)
const dirty = new Set();
let timer = null, saving = Promise.resolve();

// 새 형식 키(sb_secret_…)는 apikey 헤더에만, 예전 JWT 키는 Authorization 에도
const sbHeaders = extra => Object.assign({ apikey: SB_KEY, 'content-type': 'application/json' }, SB_KEY.startsWith('sb_') ? {} : { Authorization: `Bearer ${SB_KEY}` }, extra || {});

async function load() {
  if (useCloud) {
    const r = await fetch(`${SB_URL}/rest/v1/app_state?select=key,value`, { headers: sbHeaders() });
    if (!r.ok) throw new Error(`Supabase 읽기 실패 (${r.status}) ${await r.text().catch(() => '')}`.slice(0, 300));
    for (const row of await r.json()) mem[row.key] = row.value;
  } else {
    try { for (const f of fs.readdirSync(DATA_DIR)) if (f.endsWith('.json')) {
      try { mem[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8')); } catch (_) {}
    } } catch (_) {}
  }
}
function get(key, dflt) { return key in mem ? mem[key] : dflt; }
function set(key, value) { mem[key] = value; touch(key); }
function touch(key) { dirty.add(key); if (!timer) timer = setTimeout(flush, 1200); }

function flush() {
  timer = null;
  const keys = [...dirty]; dirty.clear();
  if (!keys.length) return saving;
  saving = saving.then(async () => {
    if (useCloud) {
      const rows = keys.map(k => ({ key: k, value: mem[k], updated_at: new Date().toISOString() }));
      try {
        const r = await fetch(`${SB_URL}/rest/v1/app_state?on_conflict=key`, {
          method: 'POST', headers: sbHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify(rows),
        });
        if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(() => '')}`.slice(0, 300));
      } catch (e) {
        console.error('Supabase 저장 실패, 잠시 뒤 다시 시도:', e.message);
        keys.forEach(k => dirty.add(k)); if (!timer) timer = setTimeout(flush, 5000);
      }
    } else {
      try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        for (const k of keys) {
          const f = path.join(DATA_DIR, k + '.json');
          fs.writeFileSync(f + '.tmp', JSON.stringify(mem[k])); fs.renameSync(f + '.tmp', f);
        }
      } catch (e) { console.error('파일 저장 실패:', e.message); }
    }
  });
  return saving;
}
// 서버가 꺼질 때 남은 것 저장
async function close() { if (timer) { clearTimeout(timer); timer = null; } await flush(); await saving; }

module.exports = { load, get, set, touch, flush, close, useCloud };
