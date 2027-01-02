import { useRef, useState } from "react";
import { searchLocations, type LocationOption } from "@/lib/placeLocation";
import { centers, type SearchCenter } from "../places";

export function LocationSearch({ initial, onSearch, onChoose }: { initial: string; onSearch: (term: string) => void; onChoose: (center: SearchCenter) => void }) {
  const [query, setQuery] = useState(initial);
  const [quick, setQuick] = useState(false);
  const [byName, setByName] = useState(Boolean(initial));
  const [results, setResults] = useState<LocationOption[]>([]);
  const [status, setStatus] = useState("");
  const request = useRef(0);

  async function search() {
    const id = ++request.current;
    setResults([]);
    if (byName) {
      onSearch(query.trim());
      return;
    }
    setQuick(!query.trim());
    if (!query.trim()) return;
    setStatus("위치를 찾고 있어요.");
    try {
      const locations = await searchLocations(query.trim());
      if (id !== request.current) return;
      if (locations.length === 1) {
        selectLocation(locations[0]);
        return;
      }
      setResults(locations);
      setStatus(locations.length ? "" : "위치를 찾지 못했어요. 주소나 장소명을 확인해 주세요.");
    } catch {
      if (id === request.current) setStatus("위치 검색에 실패했어요. 다시 시도해 주세요.");
    }
  }

  function change(value: string) {
    request.current++;
    setQuery(value);
    setResults([]);
    setStatus("");
    setQuick(false);
    if (!value.trim()) onSearch("");
  }

  function selectLocation(point: SearchCenter) {
    change("");
    onChoose(point);
  }

  const options: LocationOption[] = quick
    ? Object.values(centers).map(point => ({ ...point, label: point.station, station: true }))
    : results;
  const placeholder = byName ? "주변 업체명 검색" : "주소, 역명 또는 장소 검색";

  return (
    <section aria-label="업체 및 위치 검색">
      <form onSubmit={event => { event.preventDefault(); void search(); }}>
        <select aria-label="검색 기준" value={byName ? "name" : "location"}
          onChange={event => {
            change("");
            setByName(event.target.value === "name");
          }}>
          <option value="location">위치</option>
          <option value="name">업체명</option>
        </select>
        <button type="submit" aria-label="검색">
          <svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none">
            <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
          </svg>
        </button>
        <input type="search" aria-label={placeholder}
          placeholder={placeholder} value={query}
          onChange={event => change(event.target.value)} />
      </form>
      {status && <p role="status" className="mt-3 text-sm">{status}</p>}
      <ul className="mt-2 max-h-64 divide-y divide-surface-border overflow-auto">
        {options.map((point) => (
          <li key={point.label + point.latitude + point.longitude}>
            <button type="button" onClick={() => selectLocation(point)}
              className="w-full px-2 py-3 text-left text-sm hover:bg-surface">
              {point.label}
              {point.address && <span className="block text-xs text-foreground-muted">{point.address}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
