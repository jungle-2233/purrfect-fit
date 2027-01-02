# 공공데이터 인허가 수집

[미용업](https://www.data.go.kr/data/15154944/openapi.do), [위탁관리업](https://www.data.go.kr/data/15155055/openapi.do), [동물병원](https://www.data.go.kr/data/15154952/openapi.do)의 현재 인허가 목록을 읽는다. 폐업·휴업 이력도 비교에 필요하므로 영업 상태로 거르지 않는다.

## 실행

각 API의 활용 승인을 받은 뒤 `backend/.env` 또는 실행 환경에 `DATA_GO_KR_GROOMING_KEY`, `DATA_GO_KR_BOARDING_KEY`, `DATA_GO_KR_HOSPITAL_KEY`를 설정한다. 인증키와 결과 파일은 저장소에 올리지 않는다.

`backend/`에서 저장소 밖의 출력 파일을 지정한다. PowerShell 예시

```powershell
uv run python -m app.place_sync.collect "$HOME/places-data/licenses.json"
```

- 한 페이지에 최대 100건씩 읽는다. 네트워크 오류, 429 및 일시적인 서버 오류에는 최대 두 번 더 시도한다.
- 전체 건수 0, 수집 중 건수 변경, 페이지 누락, 중복 관리번호, 필수값 오류가 있으면 종료 코드 1로 중단한다. 세 업종이 모두 성공해야 지정한 파일을 교체한다.
- 완료 시 업종별 건수를 출력한다. JSON의 startedAt과 finishedAt은 UTC 수집 시각이며 counts는 업종별 인허가 수다. 같은 점포의 겸업 허가가 따로 집계되므로 지도 업체 수와 다르다.

## 결과 해석

- licenses 배열은 source, licenseType, managementNo로 구분한다. managementNo는 문자열이다. boarding은 위탁관리업을 뜻하며 숙박 가능 여부는 별도 확인한다.
- 코드 01·02·03은 active·suspended·closed로 변환한다. 말소와 행정처분이 섞인 04 등은 unknown으로 두고 statusCode와 rawStatus를 함께 보관한다.
- 도로명주소가 없으면 지번주소를 사용하고 비식별 표시는 유지한다. 전화번호는 일반적인 구분자만 제거한다. EPSG:5174 좌표는 [EPSG:5191](https://epsg.io/5191)의 기준점과 회전 방향을 적용해 WGS84 경위도로 변환한다. 누락·오류·국내 범위 밖의 좌표는 모두 null이다.
- 변환식 변경 전후에는 같은 인허가도 좌표와 payloadHash가 달라질 수 있다. 기존 비교본도 같은 변환식으로 다시 생성하거나 새 기준 수집본을 만든 뒤 재매칭한다. 이전 변경안을 그대로 운영 DB에 반영하지 않는다.
- sourceUpdatedAt은 DAT_UPDT_PNT를 우선하고 없으면 LAST_MDFCN_PNT를 사용한다. 한국 시간 기준이며 둘 다 없으면 null이다. payloadHash는 시각을 제외한 정제 필드의 SHA-256이다.
- 이 파일은 매칭 전 인허가 자료다. 업체 갱신 명령의 입력으로 직접 사용하지 않는다. 수집기는 DB와 지도 공개 상태를 변경하지 않는다.

## 정기 수집과 비교

DB 마이그레이션과 위 세 키를 준비하고 backend에서 전용 프로세스 하나를 실행한다.
웹 서버를 시작하거나 배포하는 것만으로는 실행되지 않는다. 운영에서 켜려면 백엔드와
같은 환경으로 별도 프로세스를 상시 실행하고 재시작 정책을 설정한다. 아래 경로는
예시다. 컨테이너를 교체해도 유지되는 비공개 볼륨을 연결하고 같은 DB를 쓰는 모든
실행에서 같은 경로를 사용한다. API 키나 결과 파일은 커밋하지 않는다.

```bash
# 매일 한국 시간 03시. --hour로 0~23시 중 선택
uv run python -m app.place_sync.scheduler /var/lib/place-sync --daily --hour 3
# 즉시 한 번 실행하거나 실패한 작업을 수동 재시도
uv run python -m app.place_sync.scheduler /var/lib/place-sync --once
```

- 지정 시각이 지나 시작해도 당일 정기 실행 기록이 없으면 한 번 실행한다. 지난 날짜는
  소급하지 않는다. 당일 정기 실행이 실패하면 원인을 해결하고 --once로 재시도한다.
  수동 실행은 별도 이력이며 당일 정기 실행을 대체하지 않는다.
- PostgreSQL 세션 잠금으로 동시 실행을 막는다. 다른 실행이 진행 중이면 정기 작업은
  1분 뒤 재확인하고 수동 작업은 busy와 종료 코드 1을 반환한다. 강제 종료 시 남은
  running 이력은 다음 잠금 획득 시 failed로 정리한다.
- 첫 수집은 인허가 증감 기준(delta=baseline)을 만들고 현재 DB 업체와 비교한다. 모든 인허가를 신규로
  집계하지 않는다. 이후 최근 success 또는 pending_review 수집본과 비교한다.
  수집본 파일이 없거나 SHA-256이 다르면 중단한다. 해당 실행의 원본 파일을 복구한다.
- 실행 UUID 디렉터리에 licenses.json과 report.json을 저장한다. DB 이력에서 완료된
  실행의 파일만 사용한다. 실패한 실행에 파일이 남아 있어도 비교 기준으로 쓰지 않는다.
  자료에는 상호·주소·전화가 포함되므로 접근 권한과 보관 기간을 관리한다.
- dry_run 모드로 place_sync_logs에만 기록한다. 업체 변경·검토 후보나 인허가 증감이
  있으면 pending_review, 없으면 success다. 실패 시 failed와 단계·예외 종류를 남긴다.
  DB 자체 장애 시에는 로그 저장이 불가능할 수 있으므로 프로세스 출력도 확인한다.
  인허가 연결은 현재 DB의 place_licenses를 읽으며 로컬 검토표의 임시 연결을 가져오지
  않는다. 매칭 결과는 [검토 안내](MATCHING.md)를 따른다. 업체와 인허가는 수정하지 않는다.

```sql
SELECT id, started_at, finished_at, status, counts, report_key, error_summary
FROM place_sync_logs
WHERE mode = 'dry_run' AND input_manifest->>'job' = 'mois-daily'
ORDER BY started_at DESC LIMIT 10;
```

## 인허가 누락 검토와 반영 재개

직전 수집본에만 있으면 `missing`, 연결 이력에만 있으면 `not_observed`다.
보고서에는 두 건수 모두 그대로 남긴다. 검토 후 `excluded`로 분류된 인허가는
업체 연결 유무와 관계없이 누락만으로 검토 대기나 Discord 알림을 발생시키지 않는다.
그 외의 누락이 하나라도 남아 있으면 자동 반영을 멈춘다.

1. 실행 이력의 `report_key`에서 누락된 출처·업종·관리번호를 찾고 원천 자료와 대조한다.
   누락만으로 폐업을 판단하거나 연결을 삭제하지 않는다.
2. 수집 오류라면 원인을 바로잡고 다시 수집한다. 연결이 잘못됐거나 대상에서 제외할
   근거가 확인되면 담당자가 해당 연결을 검토해 `excluded`로 확정한다.
   이 PR의 검사 명령은 연결 상태를 변경하지 않는다. 검토 전에는 중단을 유지한다.
3. 연결을 변경했다면 기존 보고서를 수정하지 말고 위의 `--once` 명령으로 새 보고서를 만든다.
   `uv run python -m app.place_sync.guard /var/lib/place-sync`로 재검증한다.
   다른 누락·무결성 문제·대량 변경이 남으면 계속 중단한다. 검사 자체는 업체를 갱신하지 않는다.

수집 실패 및 반영 중단 알림은 스케줄러 실행 환경 또는 `backend/.env`의
`DISCORD_WEBHOOK_DATA_ALERT`로 보낸다. 웹훅 URL은 보고서나 저장소에 기록하지 않는다.

## 테스트

`uv run pytest tests/test_place_collect.py`로 실제 인증키와 외부 요청 없이 수집 중단, 재시도, 정제와 파일 보존을 검증한다.
`uv run pytest tests/test_place_scheduler.py`로 정기 실행과 이력, 실패 복구, 중복 차단을 검증한다.

## 수집 결과 보관

매일 실행과 수동 재시도가 끝나면 같은 잠금 안에서 업체 갱신 후 30일이 지난 복구본을
반영 이력에서 제거한다. 실행 이력과 집계는 남긴다. `dry_run` 결과는 아래 기준으로 정리한다.
종료 시각부터 7일이 지난 `licenses.json`, 30일이 지난 `report.json`과 보고서 경로,
90일이 지난 실행 이력을 정리한다. 수집 실패 때도 적용한다.
다음 비교 기준인 최신 성공·검토 대기 수집본 한 건과 그 이력은 새 기준이 생길 때까지 유지한다.
인허가가 참조하는 이력도 남긴다. 파일 정리에 실패하면 이력을 유지하고 다음 실행에서 재시도한다.
모든 실행은 같은 영속 경로를 사용해야 한다. 장기 보존할 보고서는 만료 전에 별도로 복사한다.

### 확정된 연결의 업체 정보 검토 및 반영

최신 수집본과 비교 보고서로 확정 상태인 인허가 연결의 주소·전화·좌표를 대조한다.
상호가 바뀌거나 업종·영업·공개 상태를 확인해야 하는 업체는 검토 목록에 남긴다.
가상 업체와 판매자 관리 업체는 반영 대상에서 제외한다.
좌표는 이번 수집에서 값이 달라진 성분을 함께 검토한다.
주소 이전이나 좌표 변경을 거리 기준으로 자동 승인하지 않는다.

```powershell
uv run python -m app.place_sync.refresh_confirmed <수집본-경로>
uv run python -m app.place_sync.refresh_confirmed <수집본-경로> --apply <검토한-plan.json>
uv run python -m app.place_sync.refresh_confirmed <수집본-경로> --restore <반영-auditId>
```

기본 실행은 읽기 전용이다. 미리보기의 `plan` 객체를 별도 JSON에 저장하고,
검토하지 않은 업체와 필드는 제거한다. 변경 전후 값을 직접 바꾸면 반영에서 거절한다.
연결 확정 이후에는 새 수집 보고서로 확인한다.
같은 입력을 재실행하면 변경 0건과 기존 반영 ID를 반환한다.
반영 후 다른 수정이 있거나 원복된 실행이면 중단한다.
수집본 무결성·대량 변경 차단 및 30일 원복 기록은 기존 반영 정책을 따른다.


### 검증한 인허가 상태 반영 (#736)

검토한 최신 수집 실행 ID를 지정해 적용한다. 정기 비교 작업과 별도로 실행한다.

```sh
uv run python -m app.place_sync.closure /var/lib/place-sync --apply <수집-실행-ID>
```

- 공공데이터 업체에 확정 연결된 인허가에서만 영업 상태를 갱신한다. 알 수 없는 상태는 이전 판정을 유지하고, 수집 누락은 기존 검증 단계에서 반영을 중단한다.
- 미용·호텔·동물병원 진료 각각 해당 업종의 확정 인허가가 모두 휴업 또는 폐업이면 신규 체험 예약을 차단한다. 이용 전 확정·수락 대기 예약은 유지하고 예약별로 보호자에게 한 번만 안내한다. 이미 시작된 예약은 안내 대상에서 제외한다.
- 동일 인허가의 영업 재개가 확인되면 업종 차단을 해제한다. 수동 비공개 상태와 이미 취소된 예약을 보존한다.
- 업체 잠금은 예약 신청 경로와 공유한다. 인허가 상태, 알림 및 실행 기록은 같은 트랜잭션에서 반영한다. 결과의 `notified`는 새로 저장한 알림 수다.
