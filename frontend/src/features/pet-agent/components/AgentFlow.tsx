"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type CSSProperties } from "react";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useCart } from "@/entities/cart/useCart";
import { fetchProducts } from "@/entities/product/useProducts";
import { currentOwner } from "../workspaceStorage";
import { getTalk } from "../talkStore";
import { recheckReplacement } from "../recheckReplacement";
import { useProducts } from "@/entities/product/useProducts";
import { wearProduct } from "@/entities/product/wornProduct";
import { fetchRecommendations } from "../api";
import { PetStage } from "./PetStage";
import { toDogSize } from "../dogSize";
import { pickTab } from "../firstProducts";
import { GroomPanel } from "../groom/GroomPanel";
import { useGroom } from "../groom/useGroom";
import { emptyHomeText, pickHomeProducts, pickStageClothes } from "../homeProducts";
import { useShoppingTurn } from "../hooks/useShoppingTurn";
import { useFirstProducts } from "../hooks/useFirstProducts";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";
import { useWorkspaceStart } from "../hooks/useSavedWorkspace";
import { PageProfile } from "../pageProfile";
import { useFeeding } from "../play/useFeeding";
import { tryOnIds } from "../try-on/readyOutfits";
import { useCardAction } from "../try-on/useCardAction";
import { useTryOn } from "../try-on/useTryOn";
import type { HomeProduct, ShoppingProduct, ShoppingTurnResponse } from "../types";
import { stageTint } from "../stageTint";
import { useReadyOutfits } from "../try-on/useReadyOutfits";
import { DogField } from "../field/DogField";
import { BagPanel } from "./BagPanel";
import { ClothesStrip } from "./ClothesStrip";
import { CommandBar } from "./CommandBar";
import { StageIntro } from "./StageIntro";
import { TalkLog } from "./TalkLog";
import { WornCard } from "./WornCard";

// 두 화면은 같은 칸을 다르게 늘어놓은 것이다. 강아지와 입력칸은 그대로 남아서 3D를 다시 불러오지 않는다.
const STAGE =
  "[grid-template-areas:'talk'_'dog'_'strip'_'side'_'bar'] lg:[grid-template-areas:'talk_dog_side'_'strip_strip_strip'_'bar_bar_bar'] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)_auto_auto]";
const TALK =
  "[grid-template-areas:'talk'_'bar'_'dog'_'side'] lg:[grid-template-areas:'talk_dog_side'_'bar_dog_side'] lg:grid-cols-[minmax(300px,1fr)_minmax(0,1.5fr)_minmax(300px,1fr)] lg:grid-rows-[minmax(0,1fr)_auto]";
// 휴대폰에서 들판에 나가면 강아지는 위에, 옷과 대화는 아래에 붙은 판에 놓는다. 옷과 답변은 판 안에서만 움직인다.
const FIELD_SHEET =
  "max-lg:fixed max-lg:inset-x-0 max-lg:top-[76px] max-lg:bottom-0 max-lg:gap-y-2 max-lg:pt-14 max-lg:pb-4 max-lg:[grid-template-areas:'dog'_'tabs'_'strip'_'side'_'bar'] max-lg:[grid-template-rows:minmax(0,1fr)_auto_auto_auto_auto]";
// 들판 위에서도 글이 또렷하게 보이게, 칸 뒤에 원래 배경색을 비치지 않게 깐다.
const PANEL = "before:absolute before:-z-10 before:rounded-[32px] before:bg-(--tint) max-lg:before:hidden";
const SIDE_PANEL = `lg:relative ${PANEL} before:-inset-5`;
const UPPER = "before:rounded-b-none"; // 입력칸과 위아래로 이어져 한 칸처럼 보인다
// 강아지는 칸 밖으로 나가면 글 뒤로 지나간다. 짙은 강아지 위에서도 읽히게 글자 둘레에 배경색을 두른다. 배경 위에서는 안 보인다.
const HALO = "[text-shadow:0_0_2px_var(--tint),0_0_5px_var(--tint),0_0_10px_var(--tint),0_0_16px_var(--tint)] [&_.bg-brand]:[text-shadow:none]";
const APPEAR = "transition-opacity duration-300 starting:opacity-0 motion-reduce:transition-none";

/** 콩이 무대에서 시작해, 말을 걸면 대화와 고른 옷이 함께 보이는 화면으로 넘어간다. */
export function AgentFlow() {
  const profile = useDogProfile();
  const petId = profile.status === "ready" ? profile.dog?.petId : null;
  const start = useWorkspaceStart(profile.status === "loading" ? undefined : petId ?? null);
  return <PageProfile value={profile}><Flow key={start.key} owner={start.owner} profile={profile} /></PageProfile>;
}

function useCartApproval(owner: string | null) {
  const cart = useCart();
  return async (answer: ShoppingTurnResponse, signal: AbortSignal) => {
    const offer = answer.replacement;
    const failed = "교체하지 못했어요. 장바구니와 상품 정보를 다시 확인해 주세요.";
    if (!offer?.approved || !offer.approvalId || !owner) return failed;
    const key = `pet-replacement:${owner}:${offer.approvalId}`;
    try {
      if (localStorage.getItem(key)) return "이미 처리한 승인입니다. 장바구니를 확인해 주세요.";
      const [products] = await Promise.all([
        fetchProducts([offer.sourceProductId, offer.productId], signal),
        recheckReplacement(answer, offer, signal),
      ]);
      const line = cart.lines.find(l => l.productId === offer.sourceProductId && l.optionId === offer.sourceOptionId);
      const product = products.find(p => p.productId === offer.productId);
      const option = product?.options.find(o => o.optionId === offer.optionId);
      if (!line || line.quantity !== offer.quantity || !product || !option) return failed;
      const replacement = { productId: offer.productId, optionId: offer.optionId, option: option.name, quantity: offer.quantity };
      const applied = await cart.replaceSoldOut({
        type: "replaceSoldOut", line, replacement, unitPrice: offer.unitPrice, approvalId: offer.approvalId,
      }, products, () => {
        const talk = getTalk();
        return !signal.aborted && currentOwner(answer.petId) === owner && talk.owner === owner &&
          talk.petId === answer.petId && talk.sessionId === answer.sessionId && !localStorage.getItem(key);
      });
      if (!applied) return failed;
      return `장바구니에서 ${product.name} ${offer.quantity}개로 교체했어요.`;
    } catch {
      return failed;
    }
  };
}

function Flow({ owner, profile }: { owner: string | null; profile: ReturnType<typeof useDogProfile> }) {
  const pet = profile.status === "ready" ? profile.dog : null;
  const petName = pet?.name ?? null;
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const applyApproval = useCartApproval(owner);
  const chat = useShoppingTurn(pet?.petId ?? null, owner, setText, applyApproval);
  const { turn } = chat;
  const { wornProductId, stageRef, onCardAction } = useCardAction(() => {});
  // 재측정 중인 null도 서버의 판정이다. 저장된 치수로 개별 값을 채우지 않는다.
  const size = chat.measurements ?? toDogSize(pet);
  const table = chat.panel?.table;
  const tryOn = useTryOn(profile, table);
  const [isMaking, setIsMaking] = useState(false);
  // 들판에서 뛰어노는 동안에도 말하고 옷을 갈아입힐 수 있다
  const [field, setField] = useState<"opening" | "open" | "leaving" | "closed">("closed");
  const isOut = field === "open";
  const hasPanels = isOut || field === "leaving"; // 들판이 다 걷힐 때까지 글 뒤를 받친다
  const [tab, setTab] = useState<"talk" | "side">("side"); // 휴대폰의 들판에서는 자리가 좁아 답변과 상품을 번갈아 본다
  const sheet = (name: typeof tab) => !isOut ? "" : `max-lg:[grid-area:side] max-lg:h-[230px] max-lg:overflow-y-auto ${tab === name ? "" : "max-lg:hidden"}`;
  const wornHex = tryOn.outfit ? tryOn.colors.find(({ color }) => color === tryOn.color)?.hex : undefined;
  const [tappedId, setTappedId] = useState<string | null>(null);
  const groom = useGroom();
  const toggleWorn = (productId: string) => {
    groom.close(); // 미용 칸이 있던 자리에 옷 정보를 보여 준다
    setTappedId(productId);
    onCardAction({ productId, actionLabel: "입혀보기" });
  };
  const isStill = usePrefersReducedMotion();
  const feeding = useFeeding();
  const toggleFed = (item: ShoppingProduct) => {
    feeding.toggleFed(item);
    stageRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); // 휴대폰에서는 강아지가 상품 위쪽에 있다
  };

  const found = useFirstProducts(profile);
  const samples = useMemo(() => pickHomeProducts(fetchRecommendations({
    pet, activeConditions: [], categoryTab: "clothes", pinnedIds: [], previousRecommendedIds: [], dismissedMismatchIds: [], scenarioId: "home",
  })), [pet]);
  const allClothes: HomeProduct[] = found === "loading" ? [] : found ? pickTab(found, "clothes") : samples;
  const clothes = pickStageClothes(allClothes);
  // 3D 옷이 아직 없으면 바로 벗겨지지만, 누른 옷의 이름과 상품 화면으로 가는 길은 남겨 둔다.
  // 다른 화면에서 입고 온 옷은 아래 목록에 없을 수 있어 전체에서 찾는다.
  const cardId = tryOn.failure ? tappedId : wornProductId;
  const listed = allClothes.find(({ productId }) => productId === cardId);
  // 전체에도 없거나 아직 목록을 받는 중이면 그 옷의 정보만 따로 받아 같은 카드로 보여 준다.
  const own = useProducts(cardId && !listed ? [cardId] : []);
  const [ownProduct] = own.products;
  const worn: HomeProduct | undefined = listed ?? (ownProduct && {
    productId: ownProduct.productId, name: ownProduct.name, brand: ownProduct.brand, category: "clothes", price: ownProduct.unitPrice,
    imageUrl: ownProduct.imageUrl, imageFit: "contain", actionLabel: "입혀보기",
  });
  // 아래 목록에 있는 옷은 목록에서 다시 누르면 벗겨진다. 없는 옷은 카드에 벗기기 버튼을 둔다.
  const isOffStrip = wornProductId !== null && found !== "loading" && !clothes.some(({ productId }) => productId === wornProductId);
  const takeOff = () => wearProduct(null);
  const aimAt = useReadyOutfits(profile, tryOnIds(turn ? "results" : "recommend", clothes, chat.panel ?? undefined), wornProductId);

  const isBusy = turn?.status === "sending" || chat.isRestoring || profile.status === "loading";
  const send = (message: string) => {
    const trimmed = message.trim();
    if (!trimmed || isBusy) return;
    setText((current) => (current.trim() === trimmed ? "" : current)); // 다시 시도할 때 새로 쓰던 글은 남긴다
    window.scrollTo({ top: 0 }); // 휴대폰에서는 답변이 맨 위에 나온다
    const preview = wornProductId && !tryOn.isLoading && tryOn.outfit && table?.some(row => row.fittings?.[wornProductId])
      ? { productId: wornProductId, sizeLabel: tryOn.outfit.sizeLabel } : undefined;
    void chat.send(trimmed, preview);
  };
  const askWeight = () => {
    setText(current => current.trim() ? current : "방금 몸무게 재 보니 ");
    inputRef.current?.focus();
  };
  const startOver = () => {
    takeOff();
    chat.clear();
    setText("");
    inputRef.current?.focus({ preventScroll: true });
  };
  const stop = () => {
    if (turn) setText((current) => current || turn.text); // 고쳐서 다시 보낼 수 있게 남긴다
    chat.stop();
    inputRef.current?.focus({ preventScroll: true });
  };
  const facts = [["목", size.neckCm], ["가슴", size.chestCm], ["등", size.backCm]].flatMap(([part, cm]) => (cm ? [`${part} ${cm}cm`] : []));
  const notice = profile.status === "failed" ? "반려견 프로필을 불러오지 못했어요. 새로고침해 주세요."
    : chat.isRestoring ? "이전 대화를 불러오는 중이에요." : null;

  return (
    <div
      // 헤더 뒤까지 배경색을 채운다. 위쪽 여백은 ShopHeader의 글자 메뉴 헤더 높이와 같다
      data-dog-room // 강아지가 칸을 넘어가도 이 안에서는 잘리지 않는다
      className="relative -mt-[76px] flex flex-1 flex-col bg-(--tint) pt-[76px] transition-colors duration-500 motion-reduce:transition-none"
      // 흰 옷이면 배경이 순백이 되어 그 위의 반투명 흰색 버튼이 사라지므로 밝기를 0.96까지만 올린다
      style={{ "--tint": stageTint(wornHex) ?? "var(--personalized)" } as CSSProperties}
    >
      {field !== "closed" && <DogField onStep={setField} />}
      <div
        className={`mx-auto grid w-full max-w-[1440px] grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-4 px-4 py-6 transition-[grid-template-columns] duration-500 motion-reduce:transition-none sm:px-6 lg:h-[max(640px,calc(100dvh-76px))] xl:gap-x-10 xl:px-[120px] ${turn ? TALK : STAGE} ${field === "closed" ? "" : "pointer-events-none relative z-[1] *:pointer-events-auto"} ${isOut ? FIELD_SHEET : ""} ${field === "leaving" ? "max-lg:[animation:fade-in_700ms_ease-out]" : ""}`}
      >
        {isOut && (
          <>
            <div aria-hidden className="-mx-4 -mb-4 rounded-t-[28px] bg-(--tint) [grid-column:1] [grid-row:2/-1] sm:-mx-6 lg:hidden" />
            {turn && (
              <div role="group" aria-label="대화와 상품" className="z-10 flex justify-center gap-1.5 pt-3 [grid-area:tabs] lg:hidden">
                {([["talk", "답변"], ["side", "상품"]] as const).map(([name, label]) => (
                  <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}
                    className={`h-11 rounded-full px-5 text-[14px] font-bold ${tab === name ? "bg-brand text-white" : "bg-white/60 text-brand"}`}>
                    {label}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        <section key={turn ? "talk" : "intro"} aria-label="펫 에이전트의 말"
          className={`z-10 min-h-0 min-w-0 [grid-area:talk] ${APPEAR} ${hasPanels ? SIDE_PANEL : HALO} ${hasPanels && turn ? UPPER : ""} ${isOut && !turn ? "max-lg:hidden" : sheet("talk")}`}>
          {turn ? (
            <TalkLog chat={chat} turn={turn} facts={facts} needsLogin={profile.status === "ready" && profile.needsLogin}
              onReply={send} onRetry={() => chat.retry(send)} onStartOver={startOver} />
          ) : (
            <StageIntro petId={pet?.petId} onAskWeight={askWeight}
              isWearing={wornProductId !== null} isMaking={isMaking} notice={notice} isBusy={isBusy} onAsk={send}
              onExplore={pet ? chat.openStock : undefined} />
          )}
        </section>

        <div className={`isolate flex min-h-0 min-w-0 flex-col [grid-area:dog] ${isOut ? "pointer-events-none! max-lg:[&>div>div:first-child]:h-auto max-lg:[&>div>div:first-child]:flex-1 max-lg:[&>div]:min-h-0 max-lg:[&>div]:flex-1" : ""}`}>
          <PetStage size={size} stageRef={stageRef} profile={profile} tryOn={tryOn}
            showTryOnBar={Boolean(turn)} actionsOnTop showTestPickers={false} onMakingChange={setIsMaking}
            groom={groom} showGroomButton={!turn}
            onRoam={() => { groom.close(); setField("opening"); }} isOut={isOut} isBarOpaque={hasPanels}
            actionState={[feeding.action, feeding.setAction]} />
        </div>

        {turn ? (
          <aside key="bag" aria-label="맞춤 상품" className={`z-10 min-h-0 min-w-0 [grid-area:side] ${APPEAR} ${hasPanels ? SIDE_PANEL : HALO} ${sheet("side")} ${isOut ? "max-lg:[&_.scroll-fade]:overflow-visible max-lg:[&>div]:h-auto" : ""}`}>
            <BagPanel wearing={tryOn.isLoading ? null : tryOn} petName={petName} turn={turn}
              onSelect={chat.select} selectionNotice={chat.selectionNotice} onApprove={() => send("제안한 대로 교체해 줘")}
              isAllergyRegistered={pet !== null && pet.allergyStatus !== "unknown"} onAskAgain={() => send(chat.panelText)}
              answer={chat.panel} wornProductId={wornProductId} onTryOn={toggleWorn}
              foodId={feeding.foodId} onFeed={isStill ? undefined : toggleFed} />
          </aside>
        ) : (
          <>
            {groom.isOpen && <GroomPanel groom={groom} className={`z-10 max-lg:[grid-area:strip] lg:[grid-area:side] ${APPEAR}`} />}
            <aside key="worn" aria-label="지금 입은 옷"
              className={`z-10 min-w-0 [grid-area:side] ${groom.isOpen ? "hidden" : APPEAR} ${!hasPanels ? HALO : worn || cardId ? SIDE_PANEL : "lg:pointer-events-none"} ${!isOut ? "" : worn || cardId ? "max-lg:max-h-[250px] max-lg:overflow-y-auto" : "max-lg:hidden"}`}>
              {worn ? <WornCard worn={worn} petName={petName} tryOn={tryOn} onTakeOff={isOffStrip ? takeOff : undefined} /> : (
                <div className="flex h-full flex-col items-start justify-center gap-1 break-keep text-[14px] leading-[1.5] text-foreground-muted">
                  <p role="status">
                    {tryOn.failure ?? (cardId && (own.error ?? (own.ready ? "상품 정보를 찾을 수 없어요." : "옷 정보를 불러오는 중이에요.")))}
                  </p>
                  {wornProductId && own.ready && (
                    <div className="flex gap-4 font-bold text-brand">
                      {own.error && <button type="button" onClick={own.retry} className="min-h-11 hover:underline">다시 불러오기</button>}
                      <button type="button" onClick={takeOff} className="min-h-11 hover:underline">벗기기</button>
                    </div>
                  )}
                  {tryOn.failure && <button type="button" onClick={tryOn.closeFailure} className="min-h-11 font-bold text-brand hover:underline">닫기</button>}
                </div>
              )}
            </aside>
            <div className={`z-10 mx-auto w-full min-w-0 max-w-[760px] [grid-area:strip] ${groom.isOpen ? "max-lg:hidden" : APPEAR} ${hasPanels ? `relative ${PANEL} ${UPPER} before:-inset-x-[72px] before:-top-4 before:-bottom-4` : ""} ${isOut ? "max-lg:pt-3" : ""}`}>
              <ClothesStrip clothes={found === "loading" ? found : clothes} emptyText={emptyHomeText(pet, "clothes")}
                wornProductId={wornProductId} onTryOn={toggleWorn} onAim={aimAt} />
            </div>
          </>
        )}

        <div className={`z-10 mx-auto w-full max-w-[760px] [grid-area:bar] ${!hasPanels ? "" : `relative ${PANEL} before:rounded-t-none before:top-0 ${turn ? "before:-inset-x-5 before:-bottom-5" : "before:-inset-x-[72px] before:-bottom-4"}`}`}>
          <CommandBar prompt={petName ? `${petName}에게 말하기` : "펫 에이전트에게 말하기"} inputRef={inputRef}
            placeholder={turn ? undefined : `${petName ? `${petName}에게` : "펫 에이전트에게"} 말하거나 상품을 검색해 보세요`}
            text={text} onChange={setText} onSend={() => send(text)}
            onStop={turn?.status === "sending" ? stop : undefined} isBusy={isBusy} />
          {!turn && (
            <Link href="/products" className={`${isOut ? "max-lg:hidden" : ""} mx-auto mt-2 flex min-h-11 w-fit items-center px-4 text-[14px] font-medium text-brand underline decoration-brand/35 underline-offset-[5px] hover:decoration-brand sm:text-[15px] lg:-mb-3`}>
              전체 상품 보기
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
