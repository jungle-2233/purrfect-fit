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

## 검증

`uv run pytest tests/test_place_match.py tests/test_place_sync.py`로 매칭과 인허가 DB 제약을 함께 점검한다.
