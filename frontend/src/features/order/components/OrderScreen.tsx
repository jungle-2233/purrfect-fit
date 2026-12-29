"use client";

import { ProductLoadError } from "@/components/ProductLoadError";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LoginCard } from "@/components/LoginCard";
import { PawCheckbox } from "@/components/PawCheckbox";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMockSession } from "@/entities/session/useMockSession";
import { useRouter, useSearchParams } from "next/navigation";
import { won } from "@/entities/cart/cart";
import type { CartLine } from "@/entities/cart/types";
import { useOrder } from "../hooks/useOrder";
import { returnPath } from "../review";
import { CheckoutFields } from "./CheckoutFields";
import { OrderComplete, type OrderedDogView } from "./OrderComplete";
import { OrderItems } from "./OrderItems";
import { card, cardTitle, cta } from "./styles";

const invalidMessages = {
  "invalid-quantity": ["구매 수량을 확인해 주세요", "상품 상세에서 1개 이상 선택한 뒤 다시 주문해 주세요."],
  "invalid-option": ["상품 옵션을 확인해 주세요", "상품 상세에서 옵션을 다시 선택해 주세요."],
  "invalid-product": ["주문할 상품을 확인해 주세요", "상품 목록에서 다시 선택해 주세요."],
};

export function InvalidOrder({ reason }: { reason: keyof typeof invalidMessages }) {
  const [title, description] = invalidMessages[reason];
  return (
    <main className="mx-auto w-full max-w-[800px] px-5 py-9">
      <div className="space-y-4 rounded-2xl bg-white p-6">
        <h1 className="text-2xl font-black">{title}</h1>
        <p role="alert">{description}</p>
        <Link href="/" className="inline-block font-bold underline">홈으로</Link>
      </div>
    </main>
  );
}

function TestPayment({ fromCart, total, phase, needsRetry, recheck }: {
  fromCart: boolean;
  total: number;
} & Pick<ReturnType<typeof useOrder>, "phase" | "needsRetry" | "recheck">) {
  const [approved, setApproved] = useState(fromCart);
  return (
    <>
      <div className="mt-[18px] flex min-h-11 items-center">
        <PawCheckbox required disabled={!!phase} checked={approved} onChange={setApproved}
          label="상품과 금액을 확인했으며 테스트 주문에 동의해요." labelClassName="relative text-sm whitespace-normal!" />
      </div>
      {needsRetry && <p role="alert" className="mt-4 rounded-xl bg-danger-soft p-3 text-sm text-danger">
        상품 정보를 다시 확인한 뒤 결제해 주세요.
      </p>}
      <button type={needsRetry ? "button" : "submit"} onClick={needsRetry ? recheck : undefined}
        disabled={!!phase || (!needsRetry && !approved)} aria-live="polite"
        className={`${cta} mt-3.5 bg-brand text-white hover:bg-brand-hover disabled:bg-surface-muted disabled:text-foreground-muted`}>
        {phase === "checking" ? "상품 확인 중…" : phase === "ordering" ? "주문 처리 중…" :
          needsRetry ? "상품 정보 다시 확인" : `${won(total)} 테스트 결제하기`}
      </button>
    </>
  );
}

export function OrderScreen({ direct, OrderedDog }: { direct?: CartLine[]; OrderedDog: OrderedDogView }) {
  const { session, cartMerge, restoring, retryCartMerge } = useMockSession();
  const params = useSearchParams();
  const search = params.toString();
  const guestId = direct ? undefined : params.get("guestCheckout") ?? undefined;
  if (restoring || cartMerge?.status === "pending") return <p role="status">장바구니를 확인하고 있어요.</p>;
  if (cartMerge?.status === "failed") return (
    <main className="mx-auto max-w-[800px] space-y-4 px-5 py-9">
      <p role="alert">{cartMerge.message}</p>
      <button type="button" className="rounded-xl bg-brand px-4 py-3 text-white"
        onClick={() => void retryCartMerge()}>장바구니 병합 다시 시도</button>
      <Link href="/cart" className="ml-4 underline">장바구니로</Link>
    </main>
  );
  if (!session) return (
    <main className="mx-auto max-w-[800px] px-5 py-9">
      <LoginCard next={search ? "/order?" + search : "/order"}>주문하려면 로그인해 주세요.</LoginCard>
    </main>
  );
  return <SignedInOrder key={session.userId + ":" + guestId} guestId={guestId} userId={session.userId} direct={direct}
    OrderedDog={OrderedDog} />;
}

function SignedInOrder({ direct, userId, guestId, OrderedDog }: {
  direct?: CartLine[]; userId: string; guestId?: string; OrderedDog: OrderedDogView;
}) {
  const router = useRouter();
  const profile = useDogProfile();
  const dogName = (profile.status === "ready" && profile.dog?.name) || "콩이";
  const { quote, rows, blocked, edit, revised, ready, receipt, history, submitting,
    error, loadError, retry, placeOrder, showHistory, key, phase, needsRetry, recheck,
    focus, showTotalLink, recovery, recover, returnToCart } = useOrder(userId, direct, guestId);
  useEffect(() => {
    if (returnToCart) router.replace("/cart?issue=checkout");
  }, [returnToCart, router]);
  const notice = useRef<HTMLDivElement>(null);
  const total = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus && notice.current) {
      notice.current.focus({ preventScroll: true });
      notice.current.closest("li")?.scrollIntoView({ block: "start" });
    }
  }, [focus]);
  if (returnToCart) return <p role="status">장바구니에서 상품을 다시 확인해 주세요.</p>;
  if (recovery === "missing") return (
    <main className="mx-auto max-w-[800px] space-y-4 px-5 py-9">
      <h1 className="text-xl font-bold">주문 영수증을 찾을 수 없어요</h1>
      <p role="alert">다시 결제하기 전에 주문 내역에서 접수된 주문을 확인해 주세요.</p>
      <Link href="/my-page/orders" className="inline-block rounded-xl bg-brand px-4 py-3 font-bold text-white">
        주문 내역 확인하기
      </Link>
    </main>
  );
  const quoteKey = JSON.stringify(quote.rows.map(({ line, amount }) => [line, amount]));

  return (
    <main className="mx-auto w-full max-w-[1240px] px-5 py-9">
      {error && <p role="alert" className="mb-4 rounded-xl bg-danger-soft p-4 text-danger">{error}</p>}
      {recovery === "checking" ? <p role="status">이전 주문 결과를 확인하고 있어요.</p>
        : recovery === "failed" ? (
          <button type="button" className="font-bold underline" onClick={recover}>주문 결과 다시 확인</button>
        ) : history ? (
        <section className="mx-auto max-w-[800px] space-y-4">
          <h1 className="text-3xl font-black">구매 기록</h1>
          {!history.length && <p>아직 구매 기록이 없어요.</p>}
          {history.map(item => (
            <article key={item.orderItemId} className="rounded-2xl border border-surface-border bg-white p-5">
              <time dateTime={item.purchasedOn}>{item.purchasedOn}</time>
              <Link href={"/products/" + item.productId} className="ml-3 font-bold underline">
                {item.name} · {item.option}
              </Link>
            </article>
          ))}
          <Link href="/" className="underline">홈으로</Link>
        </section>
      ) : receipt ? (
        <OrderComplete receipt={receipt} dogName={dogName} showHistory={showHistory} OrderedDog={OrderedDog} />
      ) : (
        <>
          <div className="mb-6 sm:mb-8">
            <Link href={returnPath(direct)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-card px-[18px] text-sm font-bold text-brand hover:bg-white">
              <span aria-hidden>←</span>{direct ? "상품 상세로" : "장바구니로"}
            </Link>
            <h1 className="mt-5 text-[26px] leading-[1.3] font-bold tracking-[-0.03em] sm:text-[32px]">
              {loadError || (ready && !rows.length) ? "주문서" : <>{dogName}에게 고른 상품,<br />어디로 보내 드릴까요?</>}
            </h1>
          </div>
          {loadError ? <ProductLoadError message={loadError} retry={retry} /> : !ready ? <p role="status">주문 상품을 불러오고 있어요.</p> : !rows.length ? (
            <div className={`${card} space-y-4`}>
              {!error && <p>주문할 상품이 없어요.</p>}
              <Link href={returnPath(direct)} className="inline-flex min-h-11 items-center rounded-full bg-brand px-5 font-bold text-white hover:bg-brand-hover">
                {direct ? "상품 상세로 돌아가기" : "장바구니로 돌아가기"}
              </Link>
              <button type="button" className="ml-5 font-bold underline" onClick={showHistory}>구매 기록 보기</button>
            </div>
          ) : (
            <form key={key} onSubmit={placeOrder} aria-busy={submitting} onInput={event => {
              if (event.target instanceof HTMLInputElement) event.target.setCustomValidity("");
            }} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-7">
              <fieldset disabled={submitting} className="min-w-0 space-y-4">
              <section className={`${card} pb-3 sm:pb-3`}>
                <h2 className={cardTitle}>주문 상품 {rows.length}개</h2>
                <OrderItems rows={rows} edit={edit} revised={revised} submitting={submitting} focus={focus} notice={notice} />
                {showTotalLink && <button type="button" className={`${cta} mb-2 bg-surface-muted text-brand lg:hidden`}
                  onClick={() => {
                    total.current?.focus({ preventScroll: true });
                    total.current?.scrollIntoView({ block: "center" });
                  }}>새 총액 확인하기</button>}
              </section>
              <CheckoutFields userId={userId} />
              </fieldset>
              <section className={`${card} lg:sticky lg:top-6`}>
                <h2 className={`${cardTitle} mb-[18px]`}>결제 금액</h2>
                {blocked ? <p role="alert" className="rounded-xl bg-danger-soft p-3 text-danger">
                  재고가 부족한 상품의 수량을 줄이거나 구매할 수 없는 상품을 빼면 새 결제 금액을 확인할 수 있어요.
                </p> : <>
                <dl className="space-y-2.5 text-[15px] tabular-nums" aria-live="polite">
                  <div className="flex justify-between"><dt className="text-foreground-muted">상품 금액</dt><dd className="font-semibold">{won(quote.subtotal)}</dd></div>
                  <div className="flex justify-between"><dt className="text-foreground-muted">배송비</dt>
                    <dd className={quote.shipping ? "font-semibold" : "font-bold text-safe"}>{quote.shipping ? won(quote.shipping) : "무료"}</dd></div>
                  <div ref={total} tabIndex={-1} className="mt-[18px] flex items-center justify-between border-t border-surface-border pt-[18px]">
                    <dt className="font-bold">결제 예정 금액</dt>
                    <dd className="text-[26px] leading-tight font-extrabold tracking-[-0.02em]">{won(quote.total)}</dd></div>
                </dl>
                <TestPayment key={quoteKey} total={quote.total} fromCart={!direct && !revised} phase={phase} needsRetry={needsRetry} recheck={recheck} />
                </>}
                <p className="mt-3 text-center text-[13px] text-foreground-muted">실제 결제는 발생하지 않아요.</p>
              </section>
            </form>
          )}
        </>
      )}
    </main>
  );
}
