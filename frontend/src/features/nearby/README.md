# 내 주변 지도 데이터

`places.json`은 지도와 목록의 동작을 검증하려고 [한국문화정보원 공공데이터](https://www.data.go.kr/data/15111389/fileData.do) 2025년 3월 24일판의 지도 후보에서 추린 임시 표본 132곳이다. 입점 업체나 예약 정보를 이 파일에 추가하지 않는다.

## 검색 기준

- `region`은 검색 기준점을 구분한다. 실제 소재지는 각 업체의 `address`에 표시한다.
- 기본 지역은 [서울숲역](https://k-raildex.com/stations/stn-seoul-forest/)이다. 직선거리 3km 이내 72곳을 거리순으로 보여 준다. 미용 16곳과 호텔 2곳은 겸업 업체 2곳을 포함하며 동물병원은 56곳이다.
- [길음역](https://k-raildex.com/stations/stn-gireum/)과 [역삼역](https://k-raildex.com/stations/stn-yeoksam/)에서 직선거리 1.5km 이내인 업체를 거리순으로 보여 준다. 길음역 주변 26곳에는 강북구 6곳, 역삼역 주변 34곳에는 서초구 3곳이 포함된다.
- 업종은 DB와 같은 `grooming`, `hotel`, `hospital`을 저장하고 화면에서만 한국어로 표시한다. 겸업 업체는 두 필터에서 모두 찾을 수 있고 전체 목록에는 한 번만 나온다.
- 같은 좌표의 업체는 핀 번호를 나란히 표시한다. 길찾기는 원래 좌표를 사용한다.

## 지도와 주소 검색

지도와 판매자 주소 검색은 `@/lib/kakaoMaps`의 `loadMapSdk()`를 공유한다. [카카오 주소 검색](https://apis.map.kakao.com/web/sample/addr2coord/)은 로딩 후 `new sdk.services.Geocoder()`를 사용한다. 지도에 마커를 그리는 코드는 내 주변 기능에 둔다.

## API 전환 계획

1. 정제한 공공데이터를 `places` 모델과 대조하고 공개 여부와 `source_key` 중복을 검증한다.
2. 업체·병원 검색 API가 준비되면 세 기준점에서 반경, 업종, 거리순 정렬과 지도·목록의 일치 여부를 확인한다.
3. 조회를 API로 교체하면서 임시 JSON과 고정 건수에 의존하는 테스트를 제거한다. 이후 업체 정보는 DB에서만 관리한다.
