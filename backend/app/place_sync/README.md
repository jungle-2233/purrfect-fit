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

## 테스트

`uv run pytest tests/test_place_collect.py`로 실제 인증키와 외부 요청 없이 수집 중단, 재시도, 정제와 파일 보존을 검증한다.
