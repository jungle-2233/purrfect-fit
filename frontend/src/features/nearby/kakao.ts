import type { Place } from "./places";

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
interface MapSdk {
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
          if (typeof sdk.Map !== "function") return fail();
          resolve(sdk);
        });
      } catch {
        fail();
      }
    };
    script.src = "https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&appkey=" + encodeURIComponent(key);
    script.async = true;
    document.head.append(script);
  }).catch((error) => {
    sdkPromise = undefined;
    throw error;
  });
  return sdkPromise;
}

export function mountMap(
  sdk: MapSdk,
  container: HTMLElement,
  places: Place[],
  onSelect: (index: number) => void,
) {
  const points = places.map((p) => new sdk.LatLng(p.latitude, p.longitude));
  const map = new sdk.Map(container, { center: points[0], level: 4 });
  map.addControl(new sdk.ZoomControl(), sdk.ControlPosition.RIGHT);
  const bounds = new sdk.LatLngBounds();
  const pins = points.map((position, index) => {
    bounds.extend(position);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "nearby-pin";
    button.textContent = String(index + 1);
    button.setAttribute("aria-label", places[index].name + " 선택");
    button.onclick = () => onSelect(index);
    const overlay = new sdk.CustomOverlay({ map, position, content: button, clickable: true, yAnchor: 1 });
    return { button, overlay };
  });

  let focused = false;
  const fit = () => {
    if (points.length === 1) {
      map.setLevel(4);
      map.setCenter(points[0]);
    } else map.setBounds(bounds, 54, 55, 40, 36);
  };
  fit();
  const observer = new ResizeObserver(() => {
    const center = map.getCenter();
    map.relayout();
    if (focused) map.setCenter(center);
    else fit();
  });
  observer.observe(container);
  return {
    select(index: number | null) {
      pins.forEach(({ button, overlay }, i) => {
        button.setAttribute("aria-pressed", String(index === i));
        overlay.setZIndex(index === i ? 10 : 1);
      });
      focused = index !== null;
      if (index === null) return fit();
      if (map.getLevel() > 3) map.setLevel(3);
      map.setCenter(points[index]);
    },
    dispose() {
      observer.disconnect();
      for (const { button, overlay } of pins) {
        button.onclick = null;
        overlay.setMap(null);
      }
      container.replaceChildren();
    },
  };
}
