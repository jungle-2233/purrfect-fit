interface Coordinates {
  getLat(): number;
  getLng(): number;
}
interface Bounds {
  extend(point: Coordinates): void;
}
interface KakaoMap {
  setBounds(bounds: Bounds, top: number, right: number, bottom: number, left: number): void;
  setCenter(center: Coordinates): void;
  getCenter(): Coordinates;
  getLevel(): number;
  setLevel(level: number): void;
  relayout(): void;
  addControl(control: object, position: number): void;
}
export interface MapSdk {
  services: {
    Status: { OK: "OK"; ZERO_RESULT: "ZERO_RESULT"; ERROR: "ERROR" };
    Places: new () => {
      keywordSearch(
        query: string,
        callback: (results: { x: string; y: string; place_name: string; address_name: string; category_group_code: string }[], status: string) => void,
      ): void;
    };
    Geocoder: new () => {
      addressSearch(
        address: string,
        callback: (results: { x: string; y: string; address_name: string }[], status: string) => void,
      ): void;
    };
  };
  load(ready: () => void): void;
  LatLng: new (latitude: number, longitude: number) => Coordinates;
  LatLngBounds: new () => Bounds;
  Map: new (target: HTMLElement, options: { center: Coordinates; level: number }) => KakaoMap;
  ZoomControl: new () => object;
  ControlPosition: { RIGHT: number };
  CustomOverlay: new (options: {
    map: KakaoMap;
    position: Coordinates;
    content: HTMLElement;
    clickable: boolean;
    yAnchor: number;
  }) => { setMap(map: KakaoMap | null): void; setZIndex(index: number): void };
}

declare global {
  interface Window {
    kakao?: { maps?: MapSdk };
  }
}

let sdkPromise: Promise<MapSdk> | undefined;

// Strict Mode와 재방문에서도 SDK를 한 번만 요청한다. 실패한 요청은 다시 시도할 수 있다.
export function loadMapSdk(): Promise<MapSdk> {
  if (sdkPromise) return sdkPromise;
  const key = process.env.NEXT_PUBLIC_KAKAO_MAP_KEY?.trim();
  if (!key) return Promise.reject(new Error("Missing Kakao JavaScript key"));

  sdkPromise = new Promise<MapSdk>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      reject(new Error("Kakao Maps SDK unavailable"));
    };
    const timer = window.setTimeout(fail, 12000);
    script.onerror = fail;
    script.onload = () => {
      const sdk = window.kakao?.maps;
      if (!sdk?.load) return fail();
      try {
        sdk.load(() => {
          window.clearTimeout(timer);
          if (typeof sdk.Map !== "function" || !sdk.services?.Geocoder) return fail();
          resolve(sdk);
        });
      } catch {
        fail();
      }
    };
    script.src = "https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&libraries=services&appkey=" + encodeURIComponent(key);
    script.async = true;
    document.head.append(script);
  }).catch((error) => {
    sdkPromise = undefined;
    throw error;
  });
  return sdkPromise;
}
