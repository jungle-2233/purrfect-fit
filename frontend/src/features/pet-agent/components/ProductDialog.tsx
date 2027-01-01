"use client";

import { ColorSizePicker } from "@/components/ColorSizePicker";
import { hasSaleColors, splitSelection } from "@/entities/product/wornOption";
import Link from "next/link";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ShoppingReadOnly } from "../shoppingReadOnly";
import { createPortal } from "react-dom";
import { AssetImage } from "@/components/AssetImage";
import { useCartDialog } from "@/components/CartDialog";
import { won } from "@/entities/cart/cart";
import { useQuickAdd } from "@/entities/cart/useQuickAdd";
import { categoryName, getProduct, lastProduct, purchaseProduct, type PurchaseProduct } from "@/entities/product/api";
import { useProductConclusion } from "../hooks/useProductConclusion";
import type { ConversationFitting, Point } from "../productConclusion";
import { DialogDog } from "./DialogDog";

// purchaseProduct가 바꿔 준 화면용 분류 이름
const CLOTHES = categoryName("clothes");

/** 상품 상세 주소에 붙일 추천 정보 */
type Query = Record<string, string>;

export function PointRow({ tone, text, sub }: Point) {
  const isGood = tone === "good";
  return (
    <li className="flex gap-3">
      <span className={`mt-0.5 grid size-[22px] shrink-0 place-items-center rounded-full text-[13px] font-bold text-white ${isGood ? "bg-safe" : "bg-warn"}`}>
        <span aria-hidden>{isGood ? "✓" : "!"}</span>
        {!isGood && <span className="sr-only">주의</span>}
      </span>
      <div className="min-w-0 break-keep">
        <p className="text-[15px] leading-[1.5] font-bold">{text}</p>
        {sub && <p className="text-[13px] leading-[1.5] whitespace-pre-line text-foreground-muted">{sub}</p>}
      </div>
    </li>
  );
}

function Body({ item, query, fitting, close }: { item: PurchaseProduct; query?: Query; fitting?: ConversationFitting; close: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const readOnly = useContext(ShoppingReadOnly);
  const pickedOption = item.options.find(({ optionId }) => optionId === picked);
  const { conclusion, initialSizeId, size, verdict } = useProductConclusion(item, pickedOption?.sizeId, fitting);
  const isSized = item.option === "사이즈";
  // 직접 고르기 전에는 살 수 있는 추천 사이즈(애매하면 가장 가까운 사이즈)를, 옵션이 하나뿐이면 그 옵션을 골라 둔다.
  const needsColor = hasSaleColors(item);
  const initialOption = item.options.find(({ sizeId, stock }) =>
    stock > 0 && ((!fitting || !isSized) && item.options.length === 1 || (sizeId !== null && sizeId === initialSizeId)));
  const option = pickedOption ?? (needsColor ? undefined : initialOption);
  // 색상도 골라야 하는 상품은 사이즈만 골라 둔다. 해제한 뒤(picked가 "")에는 다시 골라 두지 않는다.
  const initialSize = needsColor && picked === null ? splitSelection(initialOption?.name).size : undefined;
  const variant = needsColor ? splitSelection(option?.name) : null;
  const { add, ready, pending, error } = useQuickAdd(item.productId, option?.name ?? "");
  const { showAdded } = useCartDialog();
  const { title, points, note, link, role } = conclusion;
  const label = item.soldOut ? "지금은 품절이에요"
    : !option && needsColor ? (initialSize ? "색상을 골라 주세요" : "색상과 사이즈를 골라 주세요")
    : !option ? `${item.option}${isSized ? "를" : "을"} 골라 주세요`
    : `${isSized ? `${option.name} 사이즈 ` : ""}담기 · ${won(item.unitPrice + option.extraPrice)}`;

  const addButton = (
    <button type="button" disabled={readOnly || !ready || !option || item.soldOut} aria-busy={pending}
      onClick={async () => {
        const line = await add();
        if (!line) return;
        close(); // 담았다는 알림은 이 창 뒤에 뜬다
        showAdded([line]);
      }}
      className="h-12 min-w-[180px] flex-1 rounded-full bg-brand px-5 text-[15px] font-bold text-white transition hover:bg-brand-hover disabled:opacity-60">
      {label}
    </button>
  );

  return (
    <div className="grid md:min-h-[446px] md:grid-cols-[2fr_3fr]">
      <div className="relative h-[260px] bg-surface-muted md:h-auto">
        {item.category === CLOTHES
          ? <DialogDog productId={item.productId} photo={item.imageUrl} name={item.name} color={variant?.color}
            sizeLabel={variant?.size ?? size?.sizeLabel ?? option?.name} productVerdict={verdict} verdict={fitting?.previousChest ? undefined : size}
            measurements={fitting ? fitting.measurements ?? null : undefined} />
          : <AssetImage src={item.imageUrl} alt={item.name} loading="eager" className="absolute inset-0 m-auto aspect-square h-[84%] rounded-[20px] object-cover md:h-auto md:w-[80%]" />}
      </div>
      <div className="flex flex-col justify-center gap-5 px-6 py-7 md:px-9 md:py-9">
        <div className="pr-12">
          {title[1] && <p className="mb-1 text-[13px] text-foreground-muted">{item.name}</p>}
          <h2 role={role} className="text-[28px] leading-[1.22] font-extrabold tracking-[-0.03em] text-balance break-keep md:text-[34px]">
            {title.filter(Boolean).join(" ")}
          </h2>
        </div>
        {points.length > 0 && <ul className="space-y-3">{points.map((point) => <PointRow key={point.text} {...point} />)}</ul>}
        {(note || link) && (
          <p className="text-[13px] leading-[1.5] break-keep text-foreground-muted">
            {note}{" "}
            {link && <Link href={link.href} className="font-bold whitespace-nowrap text-foreground underline underline-offset-2">{link.text}</Link>}
          </p>
        )}
        {/* 모바일은 내용이 길어도 바로 담을 수 있게 사이즈와 담기 버튼을 창 아래에 붙여 둔다. contents여야 창 전체에서 붙는다. */}
        <div className="flex flex-col gap-3 max-md:contents">
          <div inert={readOnly} className="flex flex-wrap items-center gap-2 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:-mx-6 max-md:bg-white max-md:px-6 max-md:py-3">
            {needsColor ? (
              <ColorSizePicker item={item} choice={picked ?? undefined} initialSize={initialSize} onSelect={setPicked}>{addButton}</ColorSizePicker>
            ) : (isSized || item.options.length > 1) && (
              <div role="group" aria-label={item.option} className="flex flex-wrap gap-1.5">
                {item.options.map(({ optionId, name, stock }) => (
                  <button key={optionId} type="button" disabled={stock <= 0} aria-pressed={optionId === option?.optionId}
                    title={stock <= 0 ? "품절" : undefined} onClick={() => setPicked(optionId)}
                    className="h-11 min-w-11 rounded-full bg-surface-muted px-3 text-[14px] font-bold text-foreground enabled:hover:bg-brand-soft disabled:line-through disabled:opacity-50 aria-pressed:bg-brand aria-pressed:text-white aria-pressed:hover:bg-brand">
                    {name}
                  </button>
                ))}
              </div>
            )}
            {!needsColor && addButton}
            {error && <p role="alert" className="w-full text-[13px] text-danger">{error}</p>}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12px] text-foreground-muted">
            <p>배송비 3,000원 · 받고 7일 안에 반품할 수 있어요</p>
            <Link href={{ pathname: `/products/${item.productId}`, query }} className="py-1 font-bold text-foreground hover:underline">자세히 보러가기 ›</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProductDialog({ id, query, fitting, close: onDismiss }: { id: string; query?: Query; fitting?: ConversationFitting; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  // 앞서 받은 상품 정보가 있으면 먼저 보여 주고, 새로 받으면 바꾼다. 담을 때는 가격과 재고를 다시 확인한다(useQuickAdd).
  const [item, setItem] = useState<PurchaseProduct | "loading" | "failed">(() => {
    const last = lastProduct(id);
    return last ? purchaseProduct(last) : "loading";
  });
  const [attempt, setAttempt] = useState(0);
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
  useEffect(() => {
    const controller = new AbortController();
    getProduct(id, controller.signal).then(
      (data) => !controller.signal.aborted && setItem(purchaseProduct(data)),
      () => !controller.signal.aborted && setItem((now) => (now === "loading" ? "failed" : now)),
    );
    return () => controller.abort();
  }, [id, attempt]);

  return (
    <dialog ref={ref} aria-label="상품 상세" onCancel={event => { event.preventDefault(); close(); }}
      onClick={event => { if (event.target === event.currentTarget) close(); }}
      className="m-auto max-h-[92dvh] w-[min(800px,94vw)] max-w-none overflow-x-hidden overflow-y-auto overscroll-contain rounded-[28px] bg-white text-left text-foreground backdrop:bg-[#241b17]/55">
      <button type="button" aria-label="상품 상세 닫기" onClick={close}
        className="absolute top-4 right-4 z-10 grid size-10 place-items-center rounded-full bg-surface-muted text-2xl leading-none hover:bg-brand-soft">×</button>
      {item === "loading" ? <p role="status" className="p-16 text-center">상품 정보를 불러오고 있어요.</p>
        : item === "failed" ? (
          <div className="space-y-5 p-16 text-center">
            <p role="alert">상품 정보를 불러오지 못했어요.</p>
            <button type="button" className="font-bold text-brand underline" onClick={() => { setItem("loading"); setAttempt(n => n + 1); }}>다시 시도</button>
          </div>
        ) : <Body item={item} query={query} fitting={fitting} close={close} />}
    </dialog>
  );
}

/** 누르면 상품 창이 열리는 버튼. 콩이 화면의 모든 상품 이름에 쓴다. */
export function ProductDialogButton({ productId, query, fitting, className, children }: { productId: string; query?: Query; fitting?: ConversationFitting; className: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={`text-left ${className}`}>{children}</button>
      {open && createPortal(<ProductDialog id={productId} query={query} fitting={fitting} close={() => setOpen(false)} />, document.body)}
    </>
  );
}
