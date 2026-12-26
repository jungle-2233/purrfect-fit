"use client";

import { ProductLoadError } from "@/components/ProductLoadError";
import Image from "next/image";
import Link from "next/link";
import { HeartIcon } from "@/components/HeartIcon";
import { useCartDialog } from "@/components/CartDialog";
import { useWishlist } from "@/entities/product/useWishlist";
import { useMockSession } from "@/entities/session/useMockSession";
import { useWishPurchase, type WishProduct } from "../hooks/useWishPurchase";
import { MyPageFrame } from "./MyPageFrame";

type Actions = ReturnType<typeof useWishPurchase>;
const button = "min-h-10 cursor-pointer rounded-[10px] px-2 text-[13px] font-bold disabled:cursor-not-allowed disabled:opacity-40";
const secondary = button + " border border-(--line) hover:border-brand";
const primary = button + " bg-brand text-white hover:bg-brand-hover";

function WishCard({ product, actions }: { product: WishProduct; actions: Actions }) {
  const { productId, name } = product;
  const { liked, toggle } = useWishlist(productId);
  const disabled = !actions.canPurchase(product);

  return (
    <li className="flex min-w-0 flex-col">
      <div className="relative">
        <Link href={`/products/${productId}`} aria-label={name}
          className="relative block aspect-square overflow-hidden rounded-xl border border-(--line) bg-(--field)">
          <Image unoptimized
            src={product.imageUrl}
            alt=""
            fill
            sizes="(min-width: 768px) 260px, 45vw"
            className={product.imageFit === "contain" ? "object-contain p-3" : "object-cover"}
          />
        </Link>
        <label className="absolute top-2 left-2 grid size-8 cursor-pointer place-items-center rounded-lg bg-white/95 shadow-sm has-disabled:cursor-not-allowed">
          <input type="checkbox" className="size-5 accent-brand" aria-label={name + " 선택"}
            disabled={disabled} checked={actions.selected.includes(product)} onChange={() => actions.select(productId)} />
        </label>
        <button type="button" aria-pressed={liked} aria-label={name + (liked ? " 찜 해제" : " 찜하기")}
          onClick={() => { actions.onWishToggle(productId); toggle(); }}
          className="absolute right-2.5 bottom-2.5 grid size-8 cursor-pointer place-items-center rounded-full bg-white/95 shadow-sm hover:scale-105">
          <HeartIcon filled={liked} />
        </button>
      </div>
      <Link href={`/products/${productId}`} className="group block flex-1">
        <p className="mt-3 text-xs font-bold text-(--sub)">{product.brand}</p>
        <p className="mt-0.5 text-sm font-bold group-hover:underline">{product.name}</p>
        <p className="mt-1 text-base font-bold">{(product.unitPrice + (actions.option(product)?.extraPrice ?? 0)).toLocaleString("ko-KR")}원</p>
      </Link>
      <div className="mt-2 flex min-h-9 items-center justify-between gap-2 text-xs text-foreground-muted">
        {product.soldOut ? "품절" : product.option}
        {product.choices.length > 1 ? (
          <select aria-label={name + " " + product.option} value={actions.option(product)?.optionId ?? ""}
            onChange={event => actions.change(productId, event.target.value)}
            className="h-9 min-w-16 rounded-lg border border-surface-border px-2 text-foreground">
            {product.options.map(o => <option key={o.optionId} value={o.optionId} disabled={!o.stock}>{o.name}{!o.stock && " · 품절"}</option>)}
          </select>
        ) : <span>{actions.option(product)?.name ?? "품절"}</span>}
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <button type="button" className={secondary} disabled={disabled}
          onClick={() => actions.purchase([product], false)}>장바구니</button>
        <button type="button" className={primary} disabled={disabled}
          onClick={() => actions.purchase([product], true)}>즉시 주문</button>
      </div>
    </li>
  );
}

export function WishlistPage() {
  const { session } = useMockSession();
  return <WishList key={session?.userId ?? "guest"} />;
}

function WishList() {
  const { open } = useCartDialog();
  const actions = useWishPurchase();
  const { visible, selected, count, notice } = actions;

  return (
    <MyPageFrame title="찜한 상품">
      <section aria-label="찜한 상품 목록" className="rounded-2xl border border-(--line) bg-white px-5 py-5 sm:px-7">
        <h2 aria-live="polite" className="border-b-2 border-(--brand) pb-3 text-lg font-bold">
          전체 {count}
        </h2>
        {notice && (
          <div role={notice.failed ? "alert" : "status"}
            className="fixed bottom-8 left-1/2 z-50 w-max max-w-[90vw] -translate-x-1/2 rounded-2xl bg-brand px-5 py-4 text-center text-sm font-bold text-white shadow-xl">
            {notice.text || actions.error}
            {!notice.failed && (
              <button type="button" aria-haspopup="dialog" onClick={open} className="ml-3 cursor-pointer underline">
                바로가기
              </button>
            )}
          </div>
        )}
        {actions.loadError ? <ProductLoadError message={actions.loadError} retry={actions.retry} /> : count === undefined ? (
          <p role="status" className="py-16 text-center text-sm">찜한 상품을 불러오는 중이에요.</p>
        ) : visible.length ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-border py-3">
              <label className="flex items-center gap-2 text-sm font-bold">
                <input type="checkbox" className="size-5 accent-brand" checked={actions.all}
                  ref={node => { if (node) node.indeterminate = selected.length > 0 && !actions.all; }}
                  disabled={!actions.selectable} onChange={actions.selectAll} />
                전체 선택 · {selected.length}개 선택
              </label>
              <div className="flex gap-2">
                <button type="button" className={secondary} disabled={!selected.length}
                  onClick={() => actions.purchase(selected, false)}>선택 장바구니 담기</button>
                <button type="button" className={primary} disabled={!selected.length}
                  onClick={() => actions.purchase(selected, true)}>선택 주문</button>
              </div>
            </div>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-8 py-6 md:grid-cols-3">
              {visible.map(product => <WishCard key={product.productId} product={product} actions={actions} />)}
            </ul>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-lg font-bold">아직 찜한 상품이 없어요</p>
            <p className="text-sm text-(--sub)">마음에 드는 상품의 하트를 누르면 여기에 모여요.</p>
            <Link href="/" className="mt-2 rounded-[14px] bg-(--brand) px-5 py-3 text-sm font-bold text-white">
              상품 둘러보기
            </Link>
          </div>
        )}
      </section>
    </MyPageFrame>
  );
}
