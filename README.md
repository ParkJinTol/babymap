# 아기랑 지도

수유실 · 기저귀 교환대 · 야간 소아진료를 한 지도에서 찾는 웹 서비스예요.

## 구조

| 파일 | 하는 일 |
|---|---|
| `index.html` | 화면 구성 (제목, 목록, 지도, 하단 광고 영역) |
| `app.js` | 지도 동작 (카카오맵, 검색, 가까운 곳 목록) |
| `config.js` | **자주 고칠 설정** (애드센스 ID, 처음 지도 위치) |
| `data/` | 공공데이터 (자동으로 갱신돼요. 직접 고치지 마세요) |
| `scripts/sync-toilets.mjs` | 공공데이터포털 공중화장실 API에서 데이터 받기 |
| `.github/workflows/deploy.yml` | 자동 배포 + 6시간마다 데이터 갱신 |
| `미리보기.bat` | 내 컴퓨터에서 http://localhost:8080 으로 미리보기 |

## 자동으로 되는 것

- `main` 브랜치에 올리면(push) 1~2분 뒤 사이트에 반영돼요.
- 6시간마다 공공데이터포털에서 **바뀐 데이터만** 받아 사이트를 갱신해요. 7일마다 한 번은 전체를 다시 받아요.
- 바로 갱신하려면 GitHub 저장소의 **Actions → 데이터 갱신 및 배포 → Run workflow**를 누르세요.

## 처음 한 번만 할 설정

1. **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `DATA_GO_KR_KEY`
   - Secret: 공공데이터포털 일반 인증키(Decoding)
2. **Settings → Pages → Source**를 `GitHub Actions`로 선택
3. **카카오디벨로퍼스 → 앱 → 플랫폼 키 → JavaScript 키 → JavaScript SDK 도메인**에 사이트 주소 추가
   - 예: `https://아이디.github.io`
   - 개인 도메인을 연결하면 그 주소도 추가

## 애드센스 연결

1. 개인 도메인을 연결한 뒤 애드센스에 사이트를 신청하세요. (github.io 주소는 승인이 어려워요)
2. 승인되면 `config.js`의 `ADSENSE_CLIENT`, `ADSENSE_SLOT`을 채워서 올리세요.
3. 애드센스가 요구하는 `ads.txt` 파일 내용을 받으면 저장소 맨 위에 `ads.txt`로 추가하세요.

## 데이터 출처

공공데이터포털 (행정안전부_공중화장실정보 조회서비스 등). 공공누리 이용조건에 따라 출처를 화면에 표시하고 있어요.

## 수유정보 알리미 (수유실, 좌표 포함)
- 키를 받으면 GitHub 저장소 Settings → Secrets and variables → Actions 에 `SOOYUSIL_API_KEY` 로 넣고 Actions에서 "데이터 갱신 및 배포"를 한 번 실행하면 바로 반영돼요.
- 서울교통공사·휴게소 수유실과 위치가 겹치면 수유정보 알리미 쪽 하나만 남겨요 (원본은 `data/nurse-raw.json`).
