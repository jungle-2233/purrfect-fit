# 내 주변 지도 데이터

지도와 목록은 서버가 `places`에서 조회한 같은 응답을 사용한다. 배포 서버는 RDS를 조회한다.

## 검색 기준

- 지역 선택은 검색 기준점을 바꾼다. 실제 소재지는 각 업체의 `address`에 표시한다.
- 기본 위치는 [서울숲역](https://k-raildex.com/stations/stn-seoul-forest/)이다. 서울숲역·길음역·역삼역 모두 선택한 역에서 직선거리 3km 이내인 업체를 거리순으로 보여 준다. 반경 안에 있는 인접 지역 업체도 포함한다.
- 업종은 DB와 같은 `grooming`, `hotel`, `hospital`을 저장하고 화면에서만 한국어로 표시한다. 겸업 업체는 두 필터에서 모두 찾을 수 있고 전체 목록에는 한 번만 나온다.
- 같은 좌표의 업체는 핀 번호를 나란히 표시한다. 길찾기는 원래 좌표를 사용한다.

## 지도와 주소 검색

지도와 판매자 주소 검색은 `@/lib/kakaoMaps`의 `loadMapSdk()`를 공유한다. [카카오 주소 검색](https://apis.map.kakao.com/web/sample/addr2coord/)은 로딩 후 `new sdk.services.Geocoder()`를 사용한다. 지도에 마커를 그리는 코드는 내 주변 기능에 둔다.

## 조회 API

- `GET /api/places`는 `latitude`, `longitude`와 선택적인 `category`를 받는다.
- `GET /api/hospitals`는 같은 좌표에서 병원만 조회한다. `only24Hours=true`는 24시간 운영이 확인된 병원, `openNow=true`는 한국 시간 운영표에 따라 현재 운영 중인 병원으로 제한한다.
- `GET /api/places/{placeId}`는 공개 업체의 기본 정보를 반환한다. 목록과 상세 모두 서버에서 비공개 업체를 제외한다.
