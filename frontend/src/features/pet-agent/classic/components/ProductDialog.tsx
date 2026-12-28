import { useEffect, useRef } from "react";
import { AssetImage } from "@/components/AssetImage";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { categoryName } from "@/entities/product/api";
import { useSizeVerdict } from "@/entities/product/useSizeVerdict";
import { clothingVerdict } from "../../clothingVerdict";
import { useClothingDetail } from "../useClothingDetail";
import { ClothingVerdictPanel } from "../../components/ClothingVerdictPanel";
import { useProductDialogParts } from "../../components/ProductDialogParts";
import { SimilarReviewsPanel } from "../../components/SimilarReviewsPanel";

// purchaseProduct가 바꿔 준 화면용 분류 이름
const CLOTHES = categoryName("clothes");
const EDIBLE = ["food", "snack", "health"].map(categoryName);
const panel = "rounded-2xl border border-[#eaded6] p-4";
const closeStyle = "w-full rounded-2xl border border-brand py-3 font-bold text-brand hover:bg-brand-soft";

function Feature({ title, value, needsCheck = value === "확인 필요" }: { title: string; value: string; needsCheck?: boolean }) {
  return (
    <section className={panel + " flex min-h-24 flex-col items-start gap-2"}>
      <h4 className="font-bold">{title}</h4>
      <span className={`rounded-xl px-2.5 py-1 text-xs font-semibold ${
        needsCheck ? "bg-amber-100 text-amber-900" : "bg-brand-soft text-brand"
      }`}>{value}</span>
    </section>
  );
}

function DetailBody({ id, close }: { id: string; close: () => void }) {
  const { result, retry } = useClothingDetail(id);
  const profile = useDogProfile();
  const { Options, SnackVerdict } = useProductDialogParts();
  // 먹는 상품이나 가방처럼 사이즈가 없는 상품은 사이즈를 판정하지 않는다.
  const isSized = typeof result === "object" && result.item.option === "사이즈";
  const sizeVerdict = useSizeVerdict(isSized && profile.status === "ready" ? profile.dog : null, id);
  if (result === "loading") return <p role="status" className="p-12 text-center">상품 정보를 불러오고 있어요.</p>;
  if (result === "failed") return (
    <div className="space-y-5 py-10 text-center">
      <p role="alert">상품 정보를 불러오지 못했어요.</p>
      <button type="button" className="font-bold text-brand underline" onClick={retry}>다시 시도</button>
      <button type="button" className={closeStyle} onClick={close}>닫고 계속 쇼핑하기</button>
    </div>
  );
  const verdict = clothingVerdict(profile, sizeVerdict, result.item);
  const isEdible = EDIBLE.includes(result.item.category);
  return (
    <div className="grid gap-6 text-sm md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="flex flex-col gap-4">
        <AssetImage src={result.imageUrl} alt={result.name} loading="eager"
          className={`aspect-3/2 w-full rounded-2xl bg-surface-muted ${result.item.category === CLOTHES ? "object-cover" : "object-contain"}`} />
        <div>
          <h3 className="text-lg font-bold">{result.name}</h3>
          <p className="my-1 text-2xl font-black">{result.price}</p>
          <p className="text-xs text-foreground-muted">배송비 3,000원 (50,000원 이상 무료) · 수령 후 7일 이내 반품 접수</p>
        </div>
        <div>
          {/* 추천 사이즈를 미리 골라 두려면 판정이 끝난 뒤에 보여 줘야 한다. */}
          {isSized && verdict.role === "status"
            ? <p role="status">추천 사이즈를 확인하는 중이에요.</p>
            : <Options key={verdict.recommendedSizeId} item={result.item} initialSizeId={verdict.recommendedSizeId ?? undefined} />}
        </div>
        {isSized && <p><span className="mr-2 inline-block w-14 font-bold">색상</span>확인 필요</p>}
        <section className="space-y-1 rounded-2xl bg-[#fbf7f4] p-4 text-[13px]">
          <h4 className="mb-2 text-sm font-bold">상품 정보</h4>
          {isSized && result.sizes.map(({ name, measurement }) => <p key={name}>{name} 치수 · {measurement}</p>)}
          {isEdible ? <p>원료 · {result.ingredients}</p> : <p>소재 · {result.material}</p>}
          {isSized && <p>세탁 · 확인 필요</p>}
        </section>
      </div>
      <div className="flex flex-col gap-3 md:row-span-2">
        <SnackVerdict item={result.item} />
        {isSized && <>
          <ClothingVerdictPanel view={verdict} />
          <div className="grid grid-cols-2 gap-3">
            <Feature title="추천 사이즈" value={verdict.size.text} needsCheck={verdict.size.needsCheck} />
            <Feature title="착용 방식" value={result.wearing} />
            {result.item.category === CLOTHES && <Feature title="하네스 호환" value={result.harness} />}
            {result.item.category === CLOTHES && <Feature title="후기 속 착용 정보" value="준비 중" />}
          </div>
        </>}
        <section className={panel}>
          <h4 className="font-bold">비슷한 아이 후기 요약</h4>
          <SimilarReviewsPanel productId={id} profile={profile} />
        </section>
        <section className={panel}>
          <h4 className="font-bold">상품 Q&A</h4>
          <p className="mt-3 text-foreground-muted">준비 중</p>
        </section>
      </div>
      <button type="button" onClick={close} className={closeStyle}>닫고 계속 쇼핑하기</button>
    </div>
  );
}

export function ProductDialog({ id, close: onDismiss }: { id: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  function close() {
    // DOM에서 제거하기 전에 닫아 브라우저가 상품 버튼으로 포커스를 돌려주게 한다.
    ref.current?.close();
    onDismiss();
  }
  useEffect(() => {
    const dialog = ref.current!;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      root.style.overflow = previous;
    };
  }, []);

  return (
    <dialog ref={ref} aria-label="상품 상세" onCancel={event => { event.preventDefault(); close(); }}
      onClick={event => { if (event.target === event.currentTarget) close(); }}
      className="m-auto h-dvh max-h-dvh w-full max-w-none overflow-y-auto overscroll-contain bg-white text-left text-foreground backdrop:bg-[#241b17]/55 md:h-fit md:max-h-[90dvh] md:w-[92vw] md:max-w-[1160px] md:rounded-[20px]">
      <div className="min-h-full px-5 pb-6 md:px-8 md:pb-8">
        <header className="sticky top-0 z-10 flex items-center justify-between bg-white py-4">
          <h2 className="text-xl font-extrabold">상품 상세</h2>
          <button type="button" aria-label="상품 상세 닫기" onClick={close}
            className="size-10 rounded-full border border-surface-border bg-[#fbf7f4] text-2xl hover:bg-brand-soft">×</button>
        </header>
        <DetailBody id={id} close={close} />
      </div>
    </dialog>
  );
}
