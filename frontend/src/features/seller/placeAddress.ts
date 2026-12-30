import type { MapSdk } from "@/lib/kakaoMaps";

export interface FoundAddress {
  address: string;
  latitude: number;
  longitude: number;
}

/** 화면에서 고르는 중인 주소. picked가 없으면 아직 지도 위치를 모른다. */
export interface AddressDraft {
  query: string;
  picked: FoundAddress | null;
  detail: string;
}

export const EMPTY_ADDRESS: AddressDraft = { query: "", picked: null, detail: "" };

// 카카오가 함께 보내지만 공용 타입에는 없는 값. REGION과 ROAD는 "강남구", "테헤란로"처럼 건물 번호가 없는 주소다
type KakaoAddress = { x: string; y: string; address_name: string; address_type?: string };

export function findAddresses(sdk: MapSdk, query: string): Promise<FoundAddress[]> {
  return new Promise((resolve, reject) => {
    new sdk.services.Geocoder().addressSearch(query, (results, status) => {
      if (status === sdk.services.Status.ZERO_RESULT) return resolve([]);
      if (status !== sdk.services.Status.OK) return reject(new Error("Kakao address search failed"));
      resolve(
        (results as KakaoAddress[])
          // 동네 한가운데를 가게 위치로 저장하지 않게 번지까지 있는 주소만 쓴다
          .filter((one) => one.address_type !== "REGION" && one.address_type !== "ROAD")
          .map((one) => ({ address: one.address_name, latitude: Number(one.y), longitude: Number(one.x) })),
      );
    });
  });
}

/** 저장할 주소. 서버는 주소와 좌표를 함께 받는다. 새로 고르지 않았으면 빈 값이라 저장된 주소가 그대로 남는다. */
export function toAddressUpdate({ picked, detail }: AddressDraft): Partial<FoundAddress> {
  return picked ? { ...picked, address: `${picked.address} ${detail.trim()}`.trim() } : {};
}
