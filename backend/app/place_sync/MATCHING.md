# 인허가와 기존 업체 비교

`backend/`에서 아래 명령을 실행한다. 입력과 출력은 저장소 밖에 두고 결과 파일에는 새 경로를 지정한다.

```bash
uv run python -m app.place_sync.match places.json current.json previous.json report.json
```

- places.json은 공공데이터 업체 배열이다. 비공개 업체도 넣는다. 가상 업체와 판매자 소유 업체는 제외한다. DB를 내보낼 때는 isDemo와 storeId를 함께 담는다.
- current.json과 previous.json은 각각 최신 및 직전 수집 파일이다. 두 파일 모두 counts와 licenses가 필요하다. 세 업종의 건수와 고유 키를 검증한다.
- 결과는 검토용이다. DB 쓰기, 실제 업체 등록, 비공개 전환, 예약 변경은 수행하지 않는다.

## 업체 입력 예시

```json
[{
  "sourceKey": "sample:1",
  "name": "예시 업체",
  "address": "서울 예시로 1",
  "phone": null,
  "latitude": 37.5,
  "longitude": 127.0,
  "isActive": true,
  "isDemo": false,
  "storeId": null,
  "categories": ["grooming"],
  "licenses": [
    {"source":"mois","licenseType":"grooming","managementNo":"001","matchStatus":"pending"}
  ]
}]
```

이미 확정한 연결은 matched, 추정한 연결은 pending, 제외한 연결은 excluded로 표시한다. 연결이 없으면 licenses는 빈 배열이다. 같은 인허가가 서로 다른 업체에 배정된 입력은 중단한다.

## 판정 기준

- delta는 두 수집본의 인허가 키별 차이다. added는 최신 수집본에만 있는 키이며 신규 개업을 보장하지 않는다. 직전 수집본에만 있으면 missing, 기존 연결에만 있고 두 수집본에 모두 없으면 not_observed로 구분한다. 두 경우 모두 폐업으로 간주하지 않는다.
- 인허가별 candidates에는 일치 근거와 거리(m)가 들어간다. 확정 연결이 없으면 상호·전화·주소·거리 중 복수 근거를 요구한다. 같은 건물의 주소와 좌표만으로는 연결하지 않는다. 75m는 기존 지도 비교에 사용한 검토 기준이다.
- 업체별 change_candidate는 비교 필드 차이가 있는 후보, unchanged는 비교 가능한 필드가 일치한 후보이다. 빈 값이나 마스킹된 주소로 덮어쓰지 않는다. 주소 표기나 좌표 원본 차이도 후보에 포함될 수 있다.
- review는 복수 후보, 일부 업종만 연결된 겸업, 영업 상태 변경, 오래된 자료 등 추가 확인이 필요한 경우다. unmatched는 연결 근거가 부족한 업체, keep_hidden은 기존 비공개 업체다. 영업 중인 위탁관리업이라고 바로 숙박 가능 업체가 되지는 않는다.
- licenseCounts는 인허가별 판정, placeCounts는 업체별 판정이다. 다른 업종의 인허가나 연결되지 않은 과거 폐업 이력을 해당 업체 전체의 폐업 근거로 사용하지 않는다.

## 신규 인허가 중복 검사 (#735)

백엔드에서 스케줄러와 같은 DB 및 영속 경로로 실행한다.

```bash
uv run python -m app.place_sync.duplicates /var/lib/place-sync
```

최신 수집과 직전 수집의 해시·업종별 건수·식별자를 확인한다. 첫 수집은 기준본으로만
사용한다. 직전 수집에 없던 영업 중 인허가 중 DB에 연결 이력(검토 대기·제외 포함)이
없는 건만 검사한다. 재검사 결과는 같은 수집본과 DB 상태에서 동일하다.

일반 연결 검사와 달리 중복 확인에는 판매자 관리 업체도 포함한다. 비공개 업체를
포함하고 가상 업체는 뺀다. 최신 수집본의 다른 영업 중 인허가도 업종에 관계없이
대조한다. 같은 업체로 보이는 겸업 인허가도 합치지 않고 각각 검토 대상으로 남긴다.

- `duplicate_review`는 기존 업체 또는 다른 인허가와 복수의 근거가 일치한다.
  `places`와 `licenses`에서 식별자, 일치 근거와 거리를 확인한다.
- `insufficient_evidence`는 상호와 함께 대조할 수 있는 주소·전화·좌표 등의 근거가 부족하다.
- `new_candidate`는 현재 비교 범위에서 중복 근거가 발견되지 않은 건이다. 개업이나 등록 승인을 의미하지 않는다.

결과는 표준 출력으로만 제공한다. 정기 보고서, 업체, 연결, 예약을 수정하지 않으며
위탁관리업에 호텔 서비스를 부여하지 않는다.

## 검증

`uv run pytest tests/test_place_match.py tests/test_place_sync.py tests/test_place_duplicates.py`로 매칭·중복 검사와 인허가 DB 제약을 함께 점검한다.

## 기존 업체 인허가 연결

스케줄러와 같은 DB 및 영속 경로에서 실행한다. 정기 수집은 이 명령을 호출하지 않는다.

```bash
uv run python -m app.place_sync.link /var/lib/place-sync
# 조회 결과 검토 후 동일한 대상만 저장
uv run python -m app.place_sync.link /var/lib/place-sync --apply <조회한-receipt>
```

기본 실행은 읽기 전용이다. 최신 정상 수집본과 비교에 필요한 직전 파일의 해시를
확인하고 현재 업체 기준으로 다시 매칭한다. 파일 누락·손상이나 동시 수집 시 중단한다.
업체와 인허가 판정 모두 unchanged 또는 change_candidate인 단일 후보 중
상호와 주소 또는 상호와 전화가 일치하는 경우만 선택한다. 거리만으로 보완하지 않는다.
겸업 업체는 전 업종이 기준을 충족해야 한다. 기존 연결을 덮어쓰지 않는다.

receipt는 수집 이력, 수집본 해시, 업체 ID, 인허가 키와 근거를 확인하는 값이다.
실행 시 재계산한 값이 다르면 다시 조회한다. 신규 연결은 pending으로 저장하며
last_seen_run_id는 관측한 수집 이력을 가리킨다. 연결 이력은 별도 apply 행에 기록한다.
업체 속성·공개 여부·예약은 변경하지 않는다. 검증은 `uv run pytest tests/test_place_link.py`로 한다.
