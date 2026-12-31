"use client";

import Link from "next/link";
import { useState } from "react";
import { ProductLoadError } from "@/components/ProductLoadError";
import { useReviewPreview } from "../hooks/useReviewPreview";
import { places, previewRows, url, type Kind } from "../samples";
import { ReviewRating } from "./ReviewRating";
import { PlaceArt } from "./PlaceArt";
import { ReviewForm } from "./ReviewForm";
import { ReviewList } from "./ReviewList";

const card = "rounded-3xl bg-white p-5 shadow-pawfit-sm md:p-7";
const primary = "block w-full rounded-2xl bg-brand px-4 py-4 text-center font-bold text-white hover:bg-brand-hover";
const secondary = "block rounded-2xl border border-surface-border p-3 text-center text-sm font-bold hover:bg-surface";

export function ReviewPreview({ kind, screen }: { kind: Kind; screen: string }) {
  const { saved, ready, notice, posted, invalid, unavailable, resetMode, retry, save, reset } = useReviewPreview(kind);
  const [sort, setSort] = useState("recent");
  const [filter, setFilter] = useState("all");
  const place = places[kind];
  const mine = screen === "mine";
  const existing = saved.find(row => row.kind === kind);
  const writing = screen === "write" && !existing;
  const empty = screen === "empty";
  const all = screen === "all";
  const { rows, score, counts } = previewRows(saved, kind, screen, filter, sort);
  const existingRow = rows.find(row => row.key === "saved-" + kind);
  const failed = [...invalid, ...unavailable];
  const errorMessage = [
    unavailable.length && unavailable.map(k => places[k].label).join("·") + " 후기 저장소에 접근할 수 없어요. 브라우저 저장 설정을 확인한 뒤 다시 시도해 주세요.",
    invalid.length && invalid.map(k => places[k].label).join("·") + " 후기 데이터가 손상됐어요. 손상된 후기만 초기화해 주세요.",
  ].filter(Boolean).join(" ");
  const blocked = mine ? failed.length === Object.keys(places).length : failed.includes(kind);
  const title = mine ? "내 업체 후기" : screen === "write" ? existing ? "내가 쓴 후기" : "후기 작성" : all ? "전체 이용 후기" : "보호자 이용 후기";
  return <main className="mx-auto w-full max-w-6xl px-4 pb-16 text-brand md:px-8">
    <nav aria-label="업체 후기" className="flex gap-5 border-y border-brand/10 text-sm font-bold md:gap-9 md:text-base">
      {(["grooming","hotel","mine"] as const).map(item => {
        const active = mine ? item === "mine" : item === kind;
        return <Link key={item} href={item === "mine" ? url(kind,"mine") : url(item)}
          aria-current={active ? "page" : undefined}
          className={`border-b-[3px] py-4 ${active ? "border-brand" : "border-transparent text-foreground-muted hover:text-brand"}`}>
          {item === "mine" ? "내 업체 후기" : places[item].label + " 후기"}
        </Link>;
      })}
    </nav>
    <div className="my-6 flex flex-wrap items-center justify-between gap-2 md:my-8">
      <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{title}</h1>
      <span className="text-xs text-foreground-muted">미리보기 · 이 브라우저에만 저장돼요</span>
    </div>
    <div className="grid items-start gap-5 md:grid-cols-[minmax(300px,0.85fr)_1.6fr] md:gap-7">
      <aside className={card}>
        {mine ? <>
          <p className="text-sm font-semibold text-foreground-muted">마이페이지  /  내 활동</p>
          <h2 className="my-4 text-xl font-bold">콩이와 다녀온 곳</h2>
          <p className="mb-4 text-sm">이용 완료한 예약에 후기를 남겨 보세요.</p>
          {(["grooming","hotel"] as const).map(k => <Link key={k} className="flex flex-wrap justify-between gap-1 border-t border-surface-border py-4 text-sm font-bold" href={url(k,"write")}>
            {places[k].name}<span className="text-foreground-muted">{failed.includes(k) ? "불러오기 오류" : saved.some(r=>r.kind===k) ? "내 후기 보기" : "후기 작성"} ›</span>
          </Link>)}
        </> : <>
          <PlaceArt hotel={kind === "hotel"}/>
          <div className="mt-5 flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold">{place.name}</h2>
            <span className="text-sm text-foreground-muted">성수동</span>
          </div>
          <div className="mt-3 flex gap-2">{place.tags.map(tag=><span className="rounded-lg bg-surface px-2 py-1 text-xs font-semibold" key={tag}>{tag}</span>)}</div>
          <div className="my-5 space-y-2 border-t border-surface-border pt-5 text-sm">
            <div className="flex justify-between"><strong>콩이의 예약 상세</strong><span className="rounded-full bg-safe-soft px-2 py-1 text-xs font-bold text-safe">이용 완료</span></div>
            <p className="text-foreground-muted">{place.visit}</p>
            <p className="flex justify-between gap-1"><span>{place.service}</span><b>{place.price}</b></p>
          </div>
          {screen === "write" ? <Link href={url(kind)} className={secondary}>업체 후기로 돌아가기</Link> :
            <Link className={primary} href={url(kind,"write")}>{blocked ? "후기 저장 상태 확인" : existing ? "내 후기 보기" : "이용 후기 작성하기"}</Link>}
        </>}
      </aside>
      <section className={card + " min-w-0"}>
        {(blocked || (mine && failed.length > 0)) && <ProductLoadError
          message={errorMessage}
          retry={retry}
        />}
        {notice && <p role="alert" className="mb-4 text-danger">{notice}</p>}
        {!ready ? <p role="status">후기를 불러오는 중이에요.</p> : blocked ? null : writing ? <ReviewForm petName="콩이" hint={place.hint} save={save}/> :
          screen === "write" && existingRow ? <>
            <h2 role="status" className="text-lg font-bold">{posted ? "후기를 등록했어요" : "이미 후기를 남긴 예약이에요"}</h2>
            <ReviewList rows={[existingRow]}/>
            <Link className={primary} href={url(kind,"mine")}>내 업체 후기 모아보기</Link>
          </> : <>
            {mine ? <div className="flex flex-wrap gap-2">
              {["all","grooming","hotel"].map((key,i)=><button key={key} aria-pressed={filter===key}
                onClick={()=>setFilter(key)} className="cursor-pointer rounded-full border border-surface-border px-4 py-2 text-sm font-bold aria-pressed:bg-brand aria-pressed:text-white">{["전체","미용","호텔"][i]}</button>)}
            </div> : score && <ReviewRating score={score} counts={counts} total={rows.length}/>}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-b border-surface-border pb-3">
              <h2 className="font-bold">{mine ? "작성한 후기" : "이용 후기"} {rows.length}건</h2>
              <select className="cursor-pointer text-sm" aria-label="후기 정렬" value={sort} onChange={e=>setSort(e.target.value)}>
                <option value="recent">최신순</option><option value="high">별점 높은순</option><option value="low">별점 낮은순</option>
              </select>
            </div>
            <ReviewList personal={mine} rows={mine || all ? rows : rows.slice(0,2)}/>
            {!mine && <Link className={secondary} href={url(kind, all || empty ? "detail" : "all")}>
              {all || empty ? "업체 상세로 돌아가기" : "후기 " + rows.length + "건 전체 보기"}</Link>}
          </>}
      </section>
    </div>
    <div className="mt-5 flex flex-wrap justify-end gap-4 text-xs text-foreground-muted">
      {!mine && <Link href={url(kind,empty ? "detail" : "empty")} className="underline">{empty ? "예시 복원" : "후기 없는 화면 보기"}</Link>}
      {(resetMode !== "none") && <button className="cursor-pointer underline" onClick={reset}>{resetMode === "invalid" ? "손상된 후기만 초기화" : "미리보기 초기화"}</button>}
    </div>
  </main>;
}
