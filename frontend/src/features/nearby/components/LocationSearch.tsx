import { useRef, useState } from "react";
import { searchLocations } from "../location";
import { centers, type SearchCenter } from "../places";

export function LocationSearch({ onChoose }: { onChoose: (center: SearchCenter) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchCenter[]>([]);
  const [status, setStatus] = useState("");
  const request = useRef(0);

  async function search() {
    const id = ++request.current;
    setResults([]);
    setStatus("검색 중이에요.");
    try {
      const locations = await searchLocations(query.trim());
      if (id !== request.current) return;
      setResults(locations);
      setStatus(locations.length ? "" : "검색 결과가 없어요.");
    } catch {
      if (id === request.current) setStatus("위치를 검색하지 못했어요. 다시 시도해 주세요.");
    }
  }

  return (
    <section id="nearby-location-search" aria-label="위치 변경"
      className="absolute top-full left-0 z-20 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-surface-border bg-white p-4 shadow-lg">
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); if (query.trim()) void search(); }}>
        <input aria-label="지역명 또는 주소" placeholder="지역명 또는 주소" value={query}
          onChange={(event) => {
            request.current++;
            setQuery(event.target.value);
            setResults([]);
            setStatus("");
          }}
          className="min-w-0 flex-1 rounded-lg border border-surface-border px-3 py-2 text-sm" />
        <button type="submit" disabled={!query.trim()} className="rounded-lg bg-brand px-3 py-2 text-sm text-white disabled:opacity-50">검색</button>
      </form>
      {status && <p role="status" className="mt-3 text-sm">{status}</p>}
      <ul className="mt-2 max-h-64 divide-y divide-surface-border overflow-auto">
        {(results.length || query.trim() ? results : Object.values(centers).map((point) => ({
          ...point, label: point.station,
        }))).map((point) => (
          <li key={point.label + point.latitude + point.longitude}>
            <button type="button" onClick={() => onChoose(point)}
              className="w-full px-2 py-3 text-left text-sm hover:bg-surface">{point.label}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
