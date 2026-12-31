import type { MapSdk } from "@/lib/kakaoMaps";
import { clusterPixels } from "./clusters";
import type { Category, PlaceInfo, Point } from "./places";

type Coordinate = InstanceType<MapSdk["LatLng"]>;
type ZoomEvents = {
  addListener(target: object, name: string, callback: () => void): void;
  removeListener(target: object, name: string, callback: () => void): void;
};

export function mountMap(
  sdk: MapSdk,
  container: HTMLElement,
  center: Point,
  places: PlaceInfo[],
  onSelect: (index: number) => void,
  kind?: Category,
) {
  const category = kind ?? "all";
  const points = places.map((p) => new sdk.LatLng(p.latitude, p.longitude));
  const origin = new sdk.LatLng(center.latitude, center.longitude);
  const map = new sdk.Map(container, { center: origin, level: 7 }) as InstanceType<MapSdk["Map"]> & {
    getProjection(): { containerPointFromCoords(position: Coordinate): { x: number; y: number } };
  };
  const events = (sdk as MapSdk & { event: ZoomEvents }).event;
  if (!kind) map.addControl(new sdk.ZoomControl(), sdk.ControlPosition.RIGHT);
  const bounds = new sdk.LatLngBounds();
  points.forEach(point => bounds.extend(point));
  let selected: number | null = null;
  const overlays: InstanceType<MapSdk["CustomOverlay"]>[] = [];
  function clear() {
    for (const overlay of overlays) overlay.setMap(null);
    overlays.length = 0;
  }

  function render() {
    const focused = container.ownerDocument.activeElement;
    const focusedIndex = focused instanceof HTMLElement && container.contains(focused)
      ? focused.dataset.nearbyFocusIndex
      : undefined;
    let replacement: HTMLButtonElement | undefined;
    clear();
    const level = map.getLevel();
    const projection = map.getProjection();
    const pixels = points.map(point => projection.containerPointFromCoords(point));
    const groups = clusterPixels(pixels, level > 3 ? 68 : 54);
    for (const { indices } of groups) {
      const active = selected !== null && indices.includes(selected);
      const content = document.createElement("div");
      content.className = "nearby-pins";
      const grouped = indices.length > 1 && level > 1;
      const lat = indices.reduce((sum, i) => sum + places[i].latitude, 0) / indices.length;
      const lng = indices.reduce((sum, i) => sum + places[i].longitude, 0) / indices.length;
      const position = new sdk.LatLng(lat, lng);
      const kinds = new Set(indices.flatMap(i => places[i].categories));
      const clusterKind = category !== "all" ? category : kinds.size === 1 ? places[indices[0]].categories[0] : "all";
      if (grouped) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "nearby-cluster";
        button.dataset.kind = clusterKind;
        button.dataset.count = String(indices.length);
        button.dataset.selected = String(active);
        const focusIndex = indices.find(index => String(index) === focusedIndex);
        button.dataset.nearbyFocusIndex = String(focusIndex ?? (active ? selected : indices[0]));
        if (focusIndex !== undefined) replacement = button;
        button.textContent = indices.length + "곳";
        const selection = active && selected !== null ? `, 선택한 업체 ${places[selected].name} 포함` : "";
        button.setAttribute("aria-label", `업체 ${indices.length}곳 확대${selection}`);
        button.onclick = () => {
          map.setCenter(position);
          const xs = indices.map(i => pixels[i].x);
          const ys = indices.map(i => pixels[i].y);
          const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
          const steps = Math.max(2, Math.ceil(Math.log2(85 / Math.max(1, span))));
          map.setLevel(Math.max(1, level - steps));
        };
        content.append(button);
      } else {
        for (const index of indices) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "nearby-pin";
          button.dataset.kind = category === "all" ? places[index].categories[0] : category;
          button.dataset.nearbyFocusIndex = String(index);
          if (focusedIndex === String(index)) replacement = button;
          if (kind) button.dataset.name = places[index].name;
          else button.textContent = String(index + 1);
          button.setAttribute("aria-label", places[index].name + " 선택");
          button.setAttribute("aria-pressed", String(index === selected));
          button.onclick = () => onSelect(index);
          content.append(button);
        }
      }
      const overlay = new sdk.CustomOverlay({ map, position, content, clickable: true, yAnchor: 0.5 });
      overlay.setZIndex(active ? 10 : 1);
      overlays.push(overlay);
    }
    replacement?.focus({ preventScroll: true });
  }
  events.addListener(map, "zoom_changed", render);
  const fit = () => {
    if (!points.length) {
      map.setLevel(7);
      map.setCenter(origin);
    } else if (points.length === 1) {
      map.setLevel(4);
      map.setCenter(points[0]);
    } else map.setBounds(bounds, 64, 62, 56, 48);
    render();
  };
  fit();
  let locationDot: InstanceType<MapSdk["CustomOverlay"]> | undefined;
  if (kind && "label" in center && center.label === "현재 위치") {
    const dot = document.createElement("div");
    dot.className = "gps-dot";
    locationDot = new sdk.CustomOverlay({ map, position: origin, content: dot, clickable: false, yAnchor: 0.5 });
    map.setCenter(origin);
    map.setLevel(4);
  }
  const observer = new ResizeObserver(() => {
    const current = map.getCenter();
    map.relayout();
    map.setCenter(current);
    render();
  });
  observer.observe(container);
  return {
    fit,
    zoom(delta: number) { map.setLevel(Math.max(1, map.getLevel() + delta)); },
    select(index: number | null) {
      selected = index;
      if (index !== null && points[index]) {
        map.setCenter(points[index]);
        if (map.getLevel() > 3) map.setLevel(3);
        const projection = map.getProjection();
        const pixels = points.map(p => projection.containerPointFromCoords(p));
        if (clusterPixels(pixels, 54).some(g => g.indices.length > 1 && g.indices.includes(index))) {
          map.setLevel(1);
        }
      }
      render();
    },
    dispose() {
      locationDot?.setMap(null);
      observer.disconnect();
      events.removeListener(map, "zoom_changed", render);
      clear();
      container.replaceChildren();
    },
  };
}
