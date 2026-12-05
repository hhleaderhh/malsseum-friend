# 말씀 친구 — 소년부 설교 퀴즈 + 말씀 친구 키우기 (정식 버전)

한 서버에서 두 가지가 함께 돌아가요.

| 주소 | 누가 | 하는 일 |
|---|---|---|
| `/` | 아이들 | **말씀 친구 키우기**: 반·이름·숫자 4자리로 들어와 매일 미션, 미니게임, 순위 |
| `/play` | 아이들 | **주일 말씀 퀴즈** (카훗식). 말씀 친구에 들어가 있는 아이는 퀴즈 점수가 경험치로 들어가요 |
| `/teacher` | 선생님 | 설교 한 번 올리기 → 퀴즈·미션·퍼즐 구절·가로세로가 한꺼번에 / 반·아이 관리 / 캐릭터 그림 / 백업 |
| `/admin` | 선생님 | 주일 퀴즈 진행 (QR, 시작, 넘기기) |
| `/screen` | 프로젝터 | 퀴즈 발표 화면 (보기 전용) |

비밀번호는 `/teacher` 와 `/admin` 이 같아요 (`ADMIN_PASSWORD`).

---

## 1. 무료 클라우드에 올리기 (처음 한 번, 약 20분)

노트북을 꺼도 아이들이 매일 들어올 수 있게 **Supabase(무료 저장소)** + **Render(무료 서버)** 를 씁니다.

### ① Supabase — 기록을 저장할 곳
1. https://supabase.com 에 가입 → **New project** (이름 `malsseum`, 지역 **Northeast Asia (Seoul)**, 비밀번호는 아무거나 길게).
2. 왼쪽 **SQL Editor** → 아래를 붙여 넣고 **Run**:
   ```sql
   create table if not exists app_state (key text primary key, value jsonb not null, updated_at timestamptz default now());
   alter table app_state enable row level security;
   ```
3. **Project Settings → API** (또는 Data API) 에서 두 가지를 메모:
   - **Project URL** (예: `https://abcd1234.supabase.co`)
   - **service_role** 키 (secret). ⚠️ 이 키는 Render 설정에만 넣고 다른 곳에 올리지 마세요.

### ② GitHub — 프로그램 파일 올리기
1. https://github.com 가입 → **New repository** → 이름 `malsseum-friend` → **Private** → Create.
2. **uploading an existing file** → 이 폴더의 `server.js, store.js, grow.js, package.json, README.md` 와 **public 폴더**를 끌어다 놓고 **Commit changes**.
   (`data`, `bin`, `api-key.txt`, `.env` 는 올리지 마세요)

### ③ Render — 서버
1. https://render.com 에 **GitHub로 가입** → **New + → Web Service** → `malsseum-friend` 저장소 선택.
2. Language **Node**, Build `npm install`, Start `npm start`, Instance **Free**. Name이 주소가 돼요 (예: `ourchurch` → `https://ourchurch.onrender.com`).
3. **Environment Variables**:

   | 이름 | 값 |
   |---|---|
   | `ADMIN_PASSWORD` | 선생님 비밀번호 |
   | `SUPABASE_URL` | ①에서 메모한 Project URL |
   | `SUPABASE_KEY` | ①에서 메모한 service_role 키 |
   | `ANTHROPIC_API_KEY` | (선택) 설교 자동 분석용 Claude API 키 |
4. **Create Web Service** → `Live` 가 뜨면 끝. `https://주소/healthz` 에 `"store":"supabase"` 가 보이면 저장소도 연결된 거예요.

### 잠들지 않게 하기 (권장, 무료)
Render 무료 서버는 15분 동안 아무도 안 들어오면 잠들고, 깨는 데 1분쯤 걸려요(기록은 Supabase에 있어서 안전해요).
https://uptimerobot.com (무료) 에서 **HTTP 모니터**로 `https://주소/healthz` 를 **5분마다** 확인하게 하면 계속 깨어 있어요.

### 노트북에서 쓰던 기록 옮기기
노트북 버전 `/teacher` → ④ **백업 파일 내려받기** → 클라우드 버전 `/teacher` → ④ **백업 파일로 되살리기**.

---

## 2. 매주 할 일

1. **설교 올리기** (`/teacher` ①): 파일을 올리거나 원고를 붙여 넣고
   - API 키가 있으면 **✨ AI로 한 번에 만들기**
   - 없으면 **Claude 채팅용 요청문 복사** → Claude 채팅에 붙여 넣기 → 받은 답을 **코드 붙여넣기**
2. 오른쪽에서 퀴즈 10문제·미션 7개·퍼즐 구절·가로세로 낱말을 확인/수정 → **이번 주로 적용하기**.
3. 주일: `/admin` 에서 퀴즈 진행. 끝나면 말씀 친구에 들어가 있는 아이들에게 경험치(10 + 맞힌 개수×2, 최대 30)가 자동으로 들어가요.

## 3. 아이들 규칙

- 처음: 반 고르기 → 이름 → 나만 아는 숫자 4자리 → 친구(알·물고기·새싹·사람) 고르고 이름 짓기.
- 다른 휴대폰에서도 같은 반·이름·숫자로 이어서 해요. 숫자를 잊으면 선생님이 ② 반·아이들에서 **숫자 바꾸기**.
- 매일 미션 체크 +10 (이틀 이상 연속이면 +5 보너스). 하루를 빼먹으면 ‘활동이 저조해요’, 이틀 넘게 빼먹으면 ‘활동이 많이 저조해요’가 돼요. 미션을 하면 바로 ‘성장 중이에요!’로 돌아와요.
- 미니게임(말씀 퍼즐·가로세로·말씀 버블)은 게임마다 하루 한 번 경험치. 연습은 계속 할 수 있어요.
- 성장: 0 → 40 → 120 → 250 경험치에서 다음 단계.
- 순위: 개인(누적 경험치), 반(반 친구 평균).
- 휴대폰 브라우저 메뉴의 **홈 화면에 추가**를 하면 앱처럼 열려요.

## 4. 노트북에서 실행하기 (클라우드 없이)

Node.js(https://nodejs.org, LTS)를 설치하고 `start-mac.command`(맥) / `start-windows.bat`(윈도우)를 실행해요.
`bin/cloudflared` 가 있으면 인터넷 주소가 자동으로 만들어져요(켤 때마다 주소가 바뀜). 기록은 `data` 폴더에 저장돼요.
노트북이 켜져 있을 때만 아이들이 들어올 수 있으니, 매일 쓰려면 1번(클라우드)을 권해요.

## 자주 묻는 것

- **같은 반에 이름이 같은 아이** → 두 번째 아이는 `지호B`처럼 글자를 붙여서 가입해요.
- **아이를 다른 반으로** → `/teacher` ② 표에서 반을 바꾸면 돼요. 반을 지우려면 먼저 아이들을 옮겨야 해요.
- **캐릭터 그림** → `/teacher` ③에서 단계별로 올리면 모든 아이 화면이 바뀌어요. 저작권상 쓸 수 있는 그림만 올려 주세요.
- **비밀번호를 잊었어요** → Render의 Environment에서 `ADMIN_PASSWORD` 확인.
- **Supabase 무료 프로젝트** → 일주일 넘게 아무 요청이 없으면 잠시 멈출 수 있어요. 매일 쓰거나 UptimeRobot을 켜 두면 괜찮아요.
