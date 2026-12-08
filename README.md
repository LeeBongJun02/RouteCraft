# RouteCraft

RouteCraft는 여행 조건과 방문 희망 장소를 바탕으로 날짜별 여행 일정을 만들고 저장하는 웹 애플리케이션입니다. 생성된 일정은 지도에서 확인하고, 장소 추가·삭제나 조건 변경 후 다시 구성할 수 있습니다.

## 주요 기능

- 회원가입, 로그인·로그아웃, 마이페이지 정보 수정, 비밀번호 변경, 회원 탈퇴
- 여행 플랜 생성·조회·수정·삭제 및 계정별 저장
- Google 지도에서 장소 검색, 선택한 장소 및 숙소 추가
- 생성형 AI를 활용한 여행 지역·장소 추천, 자연어 기반 일정 생성
- 날짜별 장소 순서 및 방문 시간 구성, 장소 주변 명소·맛집 추천
- 요청 조건과 장소 추가 허용 여부를 반영한 전체 일정 재구성 미리보기
- Google Routes 이동시간·거리 기반 동선 최적화 및 일정별 지도 표시
- 일본처럼 Routes 대중교통 경로 조회가 지원되지 않는 지역은 Google Maps 길찾기 링크 제공

AI는 장소와 일정 초안을 만들고, 가능한 경우 Google Routes 결과를 이용해 이동 순서를 보정합니다. 실제 운영시간과 현지 교통 상황은 출발 전에 확인해야 합니다.

## 기술 스택

- 프론트엔드: React 19, TypeScript, Vite 8
- 백엔드: Java 17, Spring Boot 3.5, Spring Data JPA
- 데이터베이스: H2 파일 데이터베이스
- 외부 서비스: OpenAI Responses API, Google Maps JavaScript API, Google Places API (New), Google Routes API

## 배포 구성

- 프론트엔드: Vercel
- 백엔드: Railway
- `frontend/vercel.json`은 `/api/*` 요청을 현재 Railway API 주소인 `https://routecraft-production-ce37f9c1.up.railway.app`으로 전달합니다.

Vercel 프로젝트 환경 변수에 `VITE_GOOGLE_MAPS_API_KEY`를 설정하세요. Google Cloud에서 Maps JavaScript API와 Places API (New)를 활성화하고, 키에 사용할 웹사이트 referrer와 API 제한을 설정해야 합니다.

Railway 백엔드 환경 변수:

| 변수 | 용도 |
|---|---|
| `OPENAI_API_KEY` | AI 추천 및 일정 생성 |
| `OPENAI_MODEL` | 선택 항목. 기본값은 `gpt-5.6-terra` |
| `GOOGLE_ROUTES_API_KEY` | 서버에서 Routes 이동시간 행렬 조회 |

배포 환경에서는 Railway의 공개 도메인과 Vercel 도메인을 확인하고, Vercel의 `/api` 재작성 대상과 Google Maps 키의 허용 referrer를 해당 도메인에 맞춰 관리하세요. OpenAI와 Routes 키는 프론트엔드에 넣지 말고 Railway 환경 변수로 관리합니다.

> 현재 기본 DB는 H2 파일 DB입니다. Railway의 파일 시스템은 영구 저장소로 보장되지 않으므로, 재배포 후에도 계정과 여행 플랜을 보존하려면 H2 데이터 파일 경로에 Railway Volume을 연결해야 합니다. Volume을 연결하지 않으면 배포 환경의 DB가 초기화될 수 있습니다.

## 로컬 실행

필요 도구: Java 17 이상, Maven, Node.js, pnpm

### 1. 백엔드

저장소 루트의 `.env.example`을 참고해 OpenAI 키를 환경 변수로 설정합니다. Routes 이동 최적화를 쓸 때는 `GOOGLE_ROUTES_API_KEY`도 설정합니다. 키가 없어도 계정·여행 플랜 기능은 사용할 수 있지만, 해당 외부 API 기능은 제한됩니다.

```powershell
$env:OPENAI_API_KEY = "발급한_OpenAI_API_키"
$env:OPENAI_MODEL = "gpt-5.6-terra"
$env:GOOGLE_ROUTES_API_KEY = "발급한_Google_Routes_API_키"
cd backend
mvn spring-boot:run
```

백엔드는 `http://localhost:8080`에서 실행되며, H2 파일은 `backend/data/routecraft.mv.db`에 생성됩니다.

### 2. 프론트엔드

```powershell
cd frontend
pnpm install
Copy-Item .env.example .env.local
```

`frontend/.env.local`에 Google Maps 키를 입력한 뒤 실행합니다.

```env
VITE_GOOGLE_MAPS_API_KEY=발급한_브라우저용_Google_Maps_API_키
```

```powershell
pnpm dev
```

프론트엔드는 `http://localhost:8443`에서 열립니다. Vite 개발 서버가 `/api` 요청을 `http://localhost:8080`으로 전달합니다. 로컬 지도 사용을 위해 Google Cloud 키 허용 referrer에 `http://localhost:8443/*`와 `http://127.0.0.1:8443/*`를 추가하세요.

## 주요 API

인증이 필요한 API는 서버 세션을 사용합니다.

| Method | Path | 설명 |
|---|---|---|
| `POST` | `/api/auth/register` | 회원가입 |
| `POST` | `/api/auth/login` | 로그인 |
| `POST` | `/api/auth/logout` | 로그아웃 |
| `GET` | `/api/auth/me` | 내 계정 조회 |
| `PUT` | `/api/auth/me` | 계정 정보 수정 |
| `PUT` | `/api/auth/me/password` | 비밀번호 변경 |
| `DELETE` | `/api/auth/me` | 회원 탈퇴 |
| `GET`, `POST` | `/api/plans` | 내 여행 플랜 목록 및 생성 |
| `GET`, `PUT`, `DELETE` | `/api/plans/{id}` | 플랜 상세·수정·삭제 |
| `POST` | `/api/ai/recommendations` | 지역 및 방문 장소 추천 |
| `POST` | `/api/ai/itinerary` | 여행 일정 생성 |
| `POST` | `/api/ai/place-suggestions` | 일정 주변 장소 추천 |

## 환경 변수 예시

저장소 루트의 `.env.example`에는 백엔드용 OpenAI·Routes 키 변수가, `frontend/.env.example`에는 프론트엔드용 Google Maps 키 변수가 있습니다. 실제 키가 포함된 `.env` 파일은 저장소에 커밋하지 마세요.
