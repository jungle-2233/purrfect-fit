"use client";

import { useRef, useState } from "react";
import { ErrorText, Note } from "@/components/Card";
import { loadMapSdk } from "@/lib/kakaoMaps";
import { EMPTY_ADDRESS, findAddresses, type AddressDraft, type FoundAddress } from "../../placeAddress";
import { InputField, plainButton } from "./fields";

type Props = { saved: string | null; draft: AddressDraft; onChange: (draft: AddressDraft) => void };

/** 주소를 찾아 고르면 지도 위치까지 정해진다. 직접 적은 글자만으로는 저장하지 않는다. */
export function AddressField({ saved, draft, onChange }: Props) {
  const [found, setFound] = useState<FoundAddress[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string>();
  const latest = useRef(0);

  function change(next: AddressDraft) {
    latest.current += 1; // 찾는 사이에 글자를 고치면 늦게 온 결과를 버린다
    setIsSearching(false);
    setFound([]);
    setError(undefined);
    onChange(next);
  }

  async function search() {
    const query = draft.query.trim();
    if (!query) return setError("도로명이나 지번 주소를 적어 주세요.");
    const request = ++latest.current;
    setIsSearching(true);
    setFound([]);
    setError(undefined);
    try {
      const addresses = await findAddresses(await loadMapSdk(), query);
      if (request !== latest.current) return;
      setFound(addresses);
      if (addresses.length === 0) setError("주소를 찾지 못했어요. 건물 번호나 번지까지 적어 주세요.");
    } catch {
      if (request === latest.current) setError("주소 검색을 열지 못했어요. 잠시 후 다시 시도해 주세요.");
    }
    if (request === latest.current) setIsSearching(false);
  }

  if (draft.picked) {
    return (
      <div className="grid gap-3">
        <div>
          <p className="mb-1.5 text-xs text-(--sub)">주소</p>
          <Note strong>{draft.picked.address}</Note>
        </div>
        <InputField label="층, 호수 (선택)" placeholder="예: 2층" value={draft.detail} maxLength={50} onChange={(event) => onChange({ ...draft, detail: event.target.value })} />
        <div><button type="button" className={plainButton} onClick={() => change(EMPTY_ADDRESS)}>다시 찾기</button></div>
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      {saved && <Note>{`지금 주소: ${saved}`}</Note>}
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <InputField
            label={saved ? "새 주소 찾기" : "주소"}
            placeholder="예: 테헤란로 152"
            value={draft.query}
            maxLength={100}
            onChange={(event) => change({ ...draft, query: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault(); // 가게 정보 전체가 저장되지 않게 한다
              search();
            }}
          />
        </div>
        <button type="button" disabled={isSearching} className={`${plainButton} shrink-0`} onClick={search}>{isSearching ? "찾는 중" : "주소 찾기"}</button>
      </div>
      <ErrorText id="place-address-error">{error}</ErrorText>
      {found.length > 0 && (
        <ul aria-label="찾은 주소" className="overflow-hidden rounded-[10px] border border-(--line)">
          {found.map((one) => (
            <li key={`${one.address} ${one.latitude} ${one.longitude}`} className="border-t border-(--line) first:border-t-0">
              <button type="button" onClick={() => change({ ...draft, picked: one })} className="min-h-10 w-full cursor-pointer px-3 py-2 text-left text-sm hover:bg-(--field)">{one.address}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
