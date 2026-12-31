import { useRef, useState } from "react";
import { searchLocations } from "../location";
import { centers, type SearchCenter } from "../places";

export function LocationSearch({ initial, onSearch, onChoose }: { initial: string; onSearch: (term: string) => void; onChoose: (center: SearchCenter) => void }) {
  const [query, setQuery] = useState(initial);
  const [ai, setAi] = useState(false);
  const [quick, setQuick] = useState(false);
  const [results, setResults] = useState<SearchCenter[]>([]);
  const [status, setStatus] = useState("");
  const request = useRef(0);

  async function search() {
    const id = ++request.current;
    setResults([]);
    onSearch(query.trim());
    setQuick(!query.trim());
    if (!query.trim()) return;
    setStatus("주소 검색 중이에요.");
    try {
      const locations = await searchLocations(query.trim());
      if (id !== request.current) return;
      setResults(locations);
      setStatus("");
    } catch {
      if (id === request.current) setStatus("주소 검색을 사용할 수 없어 주변 업체만 검색했어요.");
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

  return (
    <section aria-label="업체 및 위치 검색">
      <form onSubmit={event => { event.preventDefault(); if (!ai) void search(); }}>
        <button disabled={ai} aria-label="검색">
          <svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none">
            <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
          </svg>
        </button>
        <input type="search" aria-label="업체명 또는 지역 검색" disabled={ai}
          placeholder={ai ? "AI 추천 검색 준비 중" : "업체명 또는 지역 검색"} value={query}
          onChange={event => change(event.target.value)} />
      </form>
      <div className="modes">
        <button aria-pressed={ai} onClick={() => { change(""); setAi(true); }}>
          <span className="text-orange-500">✦</span> AI 검색
        </button>
        <button aria-pressed={!ai} onClick={() => setAi(false)}>일반 검색</button>
      </div>
      {ai && <p role="status">AI 검색 준비 중 · 아래는 거리순 목록입니다.</p>}
      {status && <p role="status" className="mt-3 text-sm">{status}</p>}
      <ul className="mt-2 max-h-64 divide-y divide-surface-border overflow-auto">
        {(!quick ? results : Object.values(centers).map((point) => ({
          ...point, label: point.station,
        }))).map((point) => (
          <li key={point.label + point.latitude + point.longitude}>
            <button type="button" onClick={() => { change(""); onChoose(point); }}
              className="w-full px-2 py-3 text-left text-sm hover:bg-surface">{point.label}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
