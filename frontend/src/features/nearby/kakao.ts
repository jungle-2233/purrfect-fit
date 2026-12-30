import type { MapSdk } from "@/lib/kakaoMaps";
import { pinGroups, type PlaceInfo } from "./places";

export function mountMap(
  sdk: MapSdk,
  container: HTMLElement,
  places: PlaceInfo[],
  onSelect: (index: number) => void,
) {
  const points = places.map((p) => new sdk.LatLng(p.latitude, p.longitude));
  const map = new sdk.Map(container, { center: points[0], level: 4 });
  map.addControl(new sdk.ZoomControl(), sdk.ControlPosition.RIGHT);
  const bounds = new sdk.LatLngBounds();
  const pins = pinGroups(places).map((indices) => {
    const position = points[indices[0]];
    bounds.extend(position);
    const content = document.createElement("div");
    content.className = "nearby-pins";
    const buttons = indices.map((index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "nearby-pin";
      button.textContent = String(index + 1);
      button.setAttribute("aria-label", places[index].name + " 선택");
      button.onclick = () => onSelect(index);
      content.append(button);
      return { button, index };
    });
    const overlay = new sdk.CustomOverlay({ map, position, content, clickable: true, yAnchor: 1 });
    return { buttons, overlay };
  });

  let focused = false;
  const fit = () => {
    if (pins.length === 1) {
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
      pins.forEach(({ buttons, overlay }) => {
        for (const pin of buttons) {
          pin.button.setAttribute("aria-pressed", String(index === pin.index));
        }
        overlay.setZIndex(buttons.some((pin) => pin.index === index) ? 10 : 1);
      });
      focused = index !== null;
      if (index === null) return fit();
      if (map.getLevel() > 3) map.setLevel(3);
      map.setCenter(points[index]);
    },
    dispose() {
      observer.disconnect();
      for (const { buttons, overlay } of pins) {
        for (const { button } of buttons) button.onclick = null;
        overlay.setMap(null);
      }
      container.replaceChildren();
    },
  };
}
