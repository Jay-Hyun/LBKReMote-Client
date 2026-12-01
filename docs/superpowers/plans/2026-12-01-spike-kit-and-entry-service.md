# 스파이크 키트 + 학생 입구 서비스 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** MeshCentral 검증용 스파이크 키트(배포 파일과 시험 절차서)와, 학생이 코드로 접속해 실행 파일을 받는 입구 서비스(MeshCentral과는 어댑터 인터페이스로 분리)를 만든다.

**Architecture:** 입구 서비스는 작은 Node.js(Fastify) 앱이다. 세션(6자리 코드, 만료, 1회 사용)은 메모리 대신 SQLite에 저장하고, MeshCentral 연동은 `MeshAdapter` 인터페이스 뒤로 숨긴다. 실제 어댑터는 스파이크로 MeshCentral의 실제 동작을 확인한 뒤 **다음 계획**에서 만든다. 이 계획에서는 가짜 어댑터로 서비스 전체를 테스트한다.

**Tech Stack:** Node.js 20, TypeScript, Fastify, better-sqlite3, vitest. MeshCentral은 docker-compose로 배포(스파이크용).

**Spec:** `docs/superpowers/specs/2026-12-01-remote-support-design.md`

## Global Constraints

- 학생 화면, 서비스 이름, 안내 문구, 도메인 어디에도 "링크브릭"/"LinkBrick" 문자열이 없어야 한다. (게시자 이름은 인증서에만 나타나며 이 계획 범위 밖)
- 학생은 익명이다. 이름, 학번 등 식별 정보를 입력받거나 저장하지 않는다.
- 세션 코드는 6자리 숫자이고, 상담원이 만든 세션만 존재한다. 서비스 이름은 임시로 `원격지원`을 쓴다.
- 로그에는 상담원 ID, 세션 시작·종료 시각만 남긴다. 화면 녹화는 없다.
- 학생 입구는 Windows만 파일을 내려준다. Mac은 안내 문구만 보여주고(추후 지원), 기타 OS도 안내만 한다.
- 세션 접속 시 "상담원이 화면을 보고 조작합니다" 동의 화면을 거친 뒤에만 다운로드 URL을 발급한다.
- 합격선, 관리자 권한 요청 허용, 상담원 30명·동시 10~15건 가정은 스펙 8절 그대로 따른다.

## Review Focus

- 만료된 코드로 접속: 404와 "만료되었습니다. 상담원에게 새 코드를 요청하세요" 안내를 보여준다. (Task 2, 3)
- 이미 사용한 코드로 재접속: 두 번째는 거부하고 안내한다. (Task 2, 3)
- 코드 무차별 대입: 같은 IP에서 틀린 코드를 짧은 시간에 반복하면 429로 막는다. (Task 3)
- 코드에 공백, 하이픈이 섞여 입력됨("123 456", "123-456"): 정상 코드로 인식한다. (Task 2)
- 동의하지 않고 join 호출: 다운로드 URL을 주지 않는다. (Task 3)
- 모바일/Mac 접속: 에러가 아니라 "PC(윈도우)에서 다시 열어주세요"류 안내를 보여준다. (Task 4)

---

## File Structure

- `server/package.json`, `server/tsconfig.json`: 의존성, 스크립트(`test`, `build`, `start`).
- `server/src/config.ts`: 환경변수 로딩(`AGENT_TOKENS`, `SESSION_TTL_MS`, `DB_PATH`).
- `server/src/sessions.ts`: 세션 저장소와 수명 규칙(생성, 조회, 사용 처리, 종료). 순수 로직과 SQLite만.
- `server/src/mesh.ts`: `MeshAdapter` 인터페이스와 `FakeMeshAdapter`.
- `server/src/ratelimit.ts`: IP별 실패 횟수 제한.
- `server/src/app.ts`: Fastify 앱 조립(라우트).
- `server/src/server.ts`: 실행 진입점.
- `server/public/index.html` 등: 학생 안내 정적 페이지.
- `server/test/*.test.ts`: 테스트.
- `ops/meshcentral/docker-compose.yml`, `ops/meshcentral/config.json`: 스파이크용 MeshCentral 배포.
- `docs/spike/phase0-runbook.md`: 스파이크 시험 절차서와 결과 기록표.

---

### Task 1: 스파이크 키트 (MeshCentral 배포 + 시험 절차서)

**Files:**
- Create: `ops/meshcentral/docker-compose.yml`
- Create: `ops/meshcentral/config.json`
- Create: `docs/spike/phase0-runbook.md`

**Interfaces:**
- Consumes: 없음.
- Produces: 사용자가 서버 1대와 윈도우 PC 1대로 실행할 수 있는 절차서. 결과 기록표는 이후 계획(실제 MeshCentral 어댑터)의 입력이 된다.

- [ ] **Step 1: `docker-compose.yml`에 MeshCentral 공식 이미지 1개 서비스를 정의한다.** 포트 443과 80, 데이터 볼륨(`./data`, `./files`, `./web`)을 마운트하고, 설정 파일은 `./config.json`을 `data/config.json`으로 둔다. 이미지 태그는 최신이 아니라 구체 버전으로 고정한다(작성 시점에 확인해서 기입).
- [ ] **Step 2: `config.json`에 최소 설정을 둔다.** 도메인 자리는 `REPLACE_WITH_DOMAIN`으로 두고, `newAccounts: false`(가입 금지), 상담원은 관리자가 직접 만든다. 2단계 인증은 `domains.""` 아래 `passwordRequirements`와 함께 켠다. 정확한 키 이름은 MeshCentral 공식 문서를 확인해 적고, 확인한 문서 URL을 파일 주석 대신 runbook에 기록한다.
- [ ] **Step 3: `phase0-runbook.md`를 쓴다.** 다음을 모두 담는다. (a) 준비물(국내 리전 VM 1대, 도메인, 윈도우 PC 1대). (b) 배포 순서. (c) 스펙 5절의 시험 5가지를 각각 "절차, 합격 기준, 결과 칸(합격/조건부/불합격, 메모)"로 표로 만든다: 설치 없이 한 번 실행으로 연결, 종료 시 흔적과 권한 잔존 없음, 서류 발급 화면(정부24 등)·결제 화면 조작, 보안 프로그램으로 인한 검은 화면, SmartScreen과 백신 경고. (d) 관리자 권한 실행(UAC 한 번 허용) 시험 한 줄. (e) 동시 15세션 부하 시험. (f) 합격선: 서류·결제 주요 흐름 조작 가능=합격, 민감 입력만 막힘=조건부, 일반 조작 불가=불합격(스펙 8절 그대로). (g) 확인 필요: MeshCentral Assistant가 실제로 "서버 설정 내장, 설치 없음, 종료 시 정리"로 동작하는지.
- [ ] **Step 4: 검증.** `grep -c "합격" docs/spike/phase0-runbook.md`가 1 이상이고, 시험 5가지와 부하 시험이 모두 문서에 있는지 눈으로 확인한다. `docker compose -f ops/meshcentral/docker-compose.yml config`가 에러 없이 통과해야 한다(docker가 없으면 이 줄은 건너뛰고 결과에 적는다).
- [ ] **Step 5: Commit**

```bash
git add ops docs/spike
git commit -m "docs: add MeshCentral spike kit and runbook"
```

---

### Task 2: 세션 저장소와 수명 규칙

**Files:**
- Create: `server/package.json`, `server/tsconfig.json`, `server/src/config.ts`, `server/src/sessions.ts`
- Test: `server/test/sessions.test.ts`

**Interfaces:**
- Consumes: 없음.
- Produces:
  - `type SessionStatus = 'waiting' | 'joined' | 'ended'`
  - `type Session = { code: string; agentId: string; createdAt: number; expiresAt: number; status: SessionStatus }`
  - `class SessionStore { constructor(db: Database, ttlMs: number) }`
  - `createSession(agentId: string, now: number): Session` (6자리 숫자, 현재 유효한 세션과 중복 없음)
  - `normalizeCode(input: string): string` (숫자 외 문자 제거)
  - `getSession(rawCode: string, now: number): Session | undefined` (없거나 만료면 undefined)
  - `markJoined(rawCode: string, now: number): Session | undefined` (waiting일 때만 joined로 바꾸고 반환, 아니면 undefined)
  - `endSession(rawCode: string, now: number): void`

- [ ] **Step 1: 스캐폴드.** `server/package.json`에 의존성(fastify, better-sqlite3)과 개발 의존성(typescript, vitest, tsx, @types/node, @types/better-sqlite3), 스크립트 `test`=`vitest run`, `build`=`tsc`, `start`=`node dist/server.js`를 둔다. `tsconfig.json`은 strict, ES2022, outDir `dist`.
- [ ] **Step 2: 실패하는 테스트를 쓴다** (`:memory:` DB, TTL 30분=1_800_000ms 사용):
  - `createSession returns a 6-digit numeric code`: `/^\d{6}$/`를 만족하고 status가 `waiting`, `expiresAt === now + ttlMs`.
  - `normalizeCode strips spaces and hyphens`: `"123 456"`와 `"123-456"` 모두 `"123456"`.
  - `getSession returns undefined after expiry`: `now + ttlMs + 1`에서 undefined.
  - `getSession accepts formatted input`: `"123-456"`로 조회해도 같은 세션.
  - `markJoined succeeds once`: 첫 호출은 status `joined`인 세션, 두 번째는 undefined.
  - `markJoined fails after expiry`: 만료 후엔 undefined.
  - `createSession never reuses an active code`: 같은 시각에 500개 생성 후 코드 중복 0.
  - `endSession then getSession returns undefined`.
- [ ] **Step 3: 실행해서 실패를 확인한다.** Run: `cd server && npm install && npx vitest run test/sessions.test.ts` — Expected: FAIL (`SessionStore` not defined).
- [ ] **Step 4: `sessions.ts`를 구현한다.** 코드는 `crypto.randomInt(0, 1_000_000)`을 6자리로 0 채움하고, 활성 세션과 겹치면 다시 뽑는다. 테이블 `sessions(code PK, agent_id, created_at, expires_at, status)`. 만료 판정은 `now > expiresAt`. `config.ts`는 `SESSION_TTL_MS`(기본 1800000), `DB_PATH`(기본 `./data/app.db`), `AGENT_TOKENS`(`id:token,id:token` 파싱) 를 노출한다.
- [ ] **Step 5: 통과 확인.** Run: `cd server && npx vitest run test/sessions.test.ts` — Expected: 8 passed.
- [ ] **Step 6: Commit**

```bash
git add server
git commit -m "feat: session store with 6-digit codes, expiry and single use"
```

---

### Task 3: API와 속도 제한

**Files:**
- Create: `server/src/mesh.ts`, `server/src/ratelimit.ts`, `server/src/app.ts`, `server/src/server.ts`
- Test: `server/test/api.test.ts`

**Interfaces:**
- Consumes: `SessionStore`, `normalizeCode`, `Session` (Task 2).
- Produces:
  - `interface MeshAdapter { createDownloadUrl(session: Session): Promise<string> }`, `class FakeMeshAdapter` (반환값 `https://example.invalid/dl/${session.code}.exe`)
  - `class FailureLimiter { constructor(maxFailures: number, windowMs: number); recordFailure(ip: string, now: number): void; isBlocked(ip: string, now: number): boolean }`
  - `buildApp(deps: { store: SessionStore; mesh: MeshAdapter; agentTokens: Map<string,string>; limiter: FailureLimiter; now: () => number }): FastifyInstance`
  - 엔드포인트:
    - `POST /api/sessions` — 헤더 `Authorization: Bearer <token>`. 성공 201 `{ code, link }`(`link`은 `/s/<code>`). 토큰 없거나 틀리면 401.
    - `GET /s/:code` — 코드가 유효하면 200 안내 페이지(Task 4), 아니면 404와 만료 안내. 틀린 코드는 limiter에 실패로 기록, 차단된 IP는 429.
    - `POST /api/sessions/:code/join` — body `{ consent: boolean, os: 'windows'|'mac'|'other' }`. `consent`가 true가 아니면 400. `os`가 windows가 아니면 422 `{ error: 'unsupported_os' }`. 코드가 없거나 만료면 404(실패 기록), 이미 사용했으면 409. 성공 200 `{ downloadUrl }`.

- [ ] **Step 1: 실패하는 테스트를 쓴다** (`app.inject` 사용, `now`는 고정 가능한 함수):
  - `POST /api/sessions without token returns 401`, `with bad token returns 401`.
  - `POST /api/sessions with valid token returns 201 with 6-digit code and /s/<code> link`.
  - `GET /s/:code unknown returns 404`.
  - `GET /s/:code expired returns 404 and message contains 만료`.
  - `join without consent returns 400 and does not call mesh adapter`.
  - `join with os mac returns 422 unsupported_os`.
  - `join with consent and windows returns 200 downloadUrl from adapter`.
  - `second join with same code returns 409`.
  - `10 wrong-code lookups from same ip then 429`, `a different ip is not blocked`.
- [ ] **Step 2: 실행해서 실패 확인.** Run: `cd server && npx vitest run test/api.test.ts` — Expected: FAIL (`buildApp` not defined).
- [ ] **Step 3: 구현.** `FailureLimiter`는 IP별 타임스탬프 배열을 `windowMs`(60_000) 안에서 세고 `maxFailures`(10) 이상이면 차단. `buildApp`은 기본 로거 설정에서 요청 본문과 IP 외 학생 정보를 로그에 남기지 않는다. `join`은 `markJoined`를 `mesh.createDownloadUrl` 호출 **전에** 실행한다(중복 사용 방지). `server.ts`는 config를 읽어 조립하고 `FakeMeshAdapter`를 쓴다(주석으로 "스파이크 후 실제 어댑터로 교체" 표시).
- [ ] **Step 4: 통과 확인.** Run: `cd server && npx vitest run` — Expected: 모든 테스트 통과.
- [ ] **Step 5: Commit**

```bash
git add server
git commit -m "feat: session API with consent gate, single-use join and brute-force limit"
```

---

### Task 4: 학생 안내 페이지

**Files:**
- Create: `server/public/session.html`, `server/public/expired.html`, `server/public/unsupported.html`, `server/public/app.js`
- Modify: `server/src/app.ts` (정적 페이지 제공 연결)
- Test: `server/test/pages.test.ts`

**Interfaces:**
- Consumes: Task 3의 `GET /s/:code`, `POST /api/sessions/:code/join`.
- Produces: 학생이 보는 화면. 흐름: 안내와 동의 체크박스 → "연결 시작" 버튼 → `join` 호출 → 다운로드 시작과 "내려받은 파일을 실행하세요. 관리자 권한 허용 창이 뜨면 허용해 주세요" 안내.

- [ ] **Step 1: 실패하는 테스트를 쓴다:**
  - `no public page contains 링크브릭 or LinkBrick`: `server/public/*`와 `GET /s/:code` 응답 본문 모두에서 대소문자 무시로 `linkbrick|링크브릭`이 없음.
  - `session page contains consent text 상담원이 화면을 보고 조작합니다`.
  - `session page disables the start button until consent is checked`: 버튼에 `disabled` 속성이 초기값으로 있음.
  - `expired page tells the student to ask the agent for a new code`.
  - `unsupported page mentions PC (윈도우)`.
- [ ] **Step 2: 실행해서 실패 확인.** Run: `cd server && npx vitest run test/pages.test.ts` — Expected: FAIL.
- [ ] **Step 3: 구현.** HTML은 외부 CDN, 외부 폰트, 추적 스크립트를 쓰지 않는다. `app.js`는 `navigator.userAgent`로 `windows`/`mac`/`other`를 판정해 `join` body에 넣고, 응답 `422`면 `unsupported.html` 내용을 보여준다. 만료/없음(404)이면 `expired.html` 내용을 보여준다. 모바일은 `other`로 취급한다. 문구는 쉬운 한국어, 제목은 `원격지원`.
- [ ] **Step 4: 통과 확인.** Run: `cd server && npx vitest run` — Expected: 모든 테스트 통과.
- [ ] **Step 5: Commit**

```bash
git add server
git commit -m "feat: student landing pages with consent and OS gating"
```

---

## Self-Review 결과 (작성자 점검)

- **스펙 커버리지**: §5 단계0 → Task 1. 단계1(입구 페이지) → Task 2~4. 단계2(상담원 화면), 단계3(서명, 백신, 정책), 실제 MeshCentral 어댑터, 코드서명 확인은 의도적으로 제외(스파이크 결과 뒤 별도 계획). 스펙 §8의 코드/세션 규칙, 동의, 익명, 로그 최소화는 Global Constraints와 Task 2~4에 반영됨.
- **타입 일관성**: `Session`, `SessionStore`, `MeshAdapter`, `FailureLimiter`, `buildApp` 이름이 Task 2~4에서 동일.
- **내 판단**: 세션 TTL 30분, 실패 10회/분 제한, 서비스 임시 이름 `원격지원`, 기술 스택(Node/Fastify/SQLite)은 내가 정함 (MeshCentral이 Node.js라 운영 도구를 통일). 바꾸려면 알려줘.
