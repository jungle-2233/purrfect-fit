"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type CSSProperties } from "react";
import { isTouchDevice } from "@/components/dog-3d/earlyOutfits";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useCart } from "@/entities/cart/useCart";
import { fetchProducts } from "@/entities/product/useProducts";
import { currentOwner } from "../workspaceStorage";
import { getTalk } from "../talkStore";
import { recheckReplacement } from "../recheckReplacement";
import { useProducts } from "@/entities/product/useProducts";
import { wearProduct } from "@/entities/product/wornProduct";
import { locateBrowser } from "@/lib/browserLocation";
import { searchAddresses, searchLocations, SEOUL_FOREST_STATION } from "@/lib/placeLocation";
import { defaultLocation } from "@/entities/address/api";
import { useMockSession } from "@/entities/session/useMockSession";
import { previousVenueRequest, resolvePlaceLocation, wantsPlaceSearch } from "../placeSearchLocation";
import type { PlaceSearchLocation } from "../shoppingApi";
import { fetchRecommendations } from "../api";
import { PetStage, type DogState } from "./PetStage";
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
import { useQuiet } from "../service-show/useQuiet";
import { useServiceShow } from "../service-show/useServiceShow";
import { useTryOn } from "../try-on/useTryOn";
import { TryOnBar } from "../try-on/TryOnBar";
import { opensTalk, replacementState } from "../talkView";
import { ShoppingReadOnly } from "../shoppingReadOnly";
import type { HomeProduct, ShoppingProduct, ShoppingTurnResponse } from "../types";
import { stageTint } from "../stageTint";
import { useReadyOutfits } from "../try-on/useReadyOutfits";
import { BagPanel } from "./BagPanel";
import { ClothesStrip } from "./ClothesStrip";
import { CommandBar } from "./CommandBar";
import { StageIntro } from "./StageIntro";
import { TalkBubble } from "./TalkBubble";
import { TalkLog } from "./TalkLog";
import { WornCard } from "./WornCard";

// 두 화면은 같은 칸을 다르게 늘어놓은 것이다. 강아지와 입력칸은 그대로 남아서 3D를 다시 불러오지 않는다.
const STAGE =
  "[grid-template-areas:'talk'_'dog'_'strip'_'side'_'bar'] lg:[grid-template-areas:'talk_dog_side'_'strip_strip_strip'_'bar_bar_bar'] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)_auto_auto]";
// 휴대폰의 대화 화면은 강아지와 최근 답변을 위에, 입력칸을 아래에 고정하고 가운데(side)만 스크롤한다. 전체 대화와 상품이 가운데를 번갈아 쓴다.
// 글을 쓰는 동안에는 키보드 자리만큼 위쪽을 줄인다. 입력칸에서 벗어나는 순간 카드가 밀려 다른 카드가 눌리지 않게 조금 늦게 되돌린다.
const PHONE_TALK =
  "max-lg:h-[max(520px,calc(100dvh-76px))] max-lg:grid-cols-[132px_minmax(0,1fr)] max-lg:grid-rows-[116px_minmax(0,1fr)_auto] max-lg:gap-x-2 max-lg:gap-y-2 max-lg:pt-0 max-lg:pb-4 max-lg:transition-[grid-template-rows,grid-template-columns] max-lg:delay-100 max-lg:duration-1 max-lg:has-[form_input:focus]:h-[max(320px,calc(100dvh-76px))] max-lg:has-[form_input:focus]:grid-cols-[64px_minmax(0,1fr)] max-lg:has-[form_input:focus]:grid-rows-[52px_minmax(0,1fr)_auto]";
const TALK =
  "[grid-template-areas:'dog_bubble'_'side_side'_'bar_bar'] lg:[grid-template-areas:'talk_dog_side'_'bar_dog_side'] lg:grid-cols-[minmax(300px,1fr)_minmax(0,1.5fr)_minmax(300px,1fr)] lg:grid-rows-[minmax(0,1fr)_auto]";
// 강아지는 칸 밖으로 나가면 글 뒤로 지나간다. 짙은 강아지 위에서도 읽히게 글자 둘레에 배경색을 두른다. 배경 위에서는 안 보인다.
const HALO = "[text-shadow:0_0_2px_var(--tint),0_0_5px_var(--tint),0_0_10px_var(--tint),0_0_16px_var(--tint)] [&_.bg-brand]:[text-shadow:none]";
const PHONE_AWAY = "max-lg:invisible"; // 자리는 남겨 두어 스크롤 위치를 잃지 않는다
const APPEAR = "transition-opacity duration-300 starting:opacity-0 motion-reduce:transition-none";

/** 콩이 무대에서 시작해, 말을 걸면 대화와 고른 옷이 함께 보이는 화면으로 넘어간다. */
export function AgentFlow() {
  const profile = useDogProfile();
  const petId = profile.status === "ready" ? profile.dog?.petId : null;
  const start = useWorkspaceStart(profile.status === "loading" ? undefined : petId ?? null);
  return <PageProfile value={profile}><Flow key={start.key} owner={start.owner} profile={profile} /></PageProfile>;
}

function cartApproval(owner: string | null, cart: ReturnType<typeof useCart>) {
  return async (answer: ShoppingTurnResponse, signal: AbortSignal) => {
    const offer = answer.replacement;
    if (!offer?.approved || !offer.approvalId || !owner) return;
    const key = `pet-replacement:${owner}:${offer.approvalId}`;
    try {
      if (localStorage.getItem(key)) return;
      const [products] = await Promise.all([
        fetchProducts([offer.sourceProductId, offer.productId], signal),
        recheckReplacement(answer, offer, signal),
      ]);
      const line = cart.lines.find(l => l.productId === offer.sourceProductId && l.optionId === offer.sourceOptionId);
      const product = products.find(p => p.productId === offer.productId);
      const option = product?.options.find(o => o.optionId === offer.optionId);
      if (!line || line.quantity !== offer.quantity || !product || !option) return;
      const replacement = { productId: offer.productId, optionId: offer.optionId, option: option.name, quantity: offer.quantity };
      await cart.replaceSoldOut({
        type: "replaceSoldOut", line, replacement, unitPrice: offer.unitPrice, approvalId: offer.approvalId,
      }, products, () => {
        const talk = getTalk();
        return !signal.aborted && currentOwner(answer.petId) === owner && talk.owner === owner &&
          talk.petId === answer.petId && talk.sessionId === answer.sessionId && !localStorage.getItem(key);
      });
    } catch {
      // 현재 상태는 승인 ID의 실제 저장 기록을 통해 화면에 표시한다.
      return;
    }
  };
}

function Flow({ owner, profile }: { owner: string | null; profile: ReturnType<typeof useDogProfile> }) {
  const pet = profile.status === "ready" ? profile.dog : null;
  const petName = pet?.name ?? null;
  const [text, setText] = useState("");
  const [locating, setLocating] = useState(false);
  const locatingRef = useRef(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const { session } = useMockSession();
  const inputRef = useRef<HTMLInputElement>(null);
  const cart = useCart();
  const chat = useShoppingTurn(pet?.petId ?? null, owner, setText, cartApproval(owner, cart));
  const { turn } = chat;
  const [talkPick, setTalkPick] = useState<boolean | null>(null); // 휴대폰에서 대화와 상품 중 직접 고른 쪽
  const isTalkShown = turn !== null && (talkPick ?? opensTalk(turn, chat.panel !== null));
  const [changedTurn, setChangedTurn] = useState<typeof turn>(null); // 프로필에 저장할 변화가 뜬 답변
  const approved = chat.panel?.replacement;
  const approvalNotice = approved?.approved && approved.approvalId ? (
    cart.approvalIds?.includes(approved.approvalId) ? "장바구니에서 교체했어요."
      : "교체는 승인됐어요. 장바구니 적용은 확인하지 못했어요."
  ) : undefined;
  const { wornProductId, stageRef, onCardAction } = useCardAction(() => {});
  // 재측정 중인 null도 서버의 판정이다. 저장된 치수로 개별 값을 채우지 않는다.
  const size = chat.measurements ?? toDogSize(pet);
  const table = chat.panel?.table;
  const [dogState, setDogState] = useState<DogState>("shown");
  const isFailed = dogState === "failed"; // 강아지가 사진이라 옷을 입히거나 음식을 먹일 수 없다
  const tryOn = useTryOn(profile, table, !isFailed);
  const wornHex = tryOn.outfit ? tryOn.colors.find(({ color }) => color === tryOn.color)?.hex : undefined;
  const [tappedId, setTappedId] = useState<string | null>(null);
  const groom = useGroom(pet?.breed ?? null);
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

  const isQuiet = useQuiet(); // 화면을 누르거나 글을 쓰면 서비스 보여 주기를 멈췄다가, 한동안 가만히 두면 다시 한다
  const serviceShow = useServiceShow(!turn && isQuiet && !isStill && !text && wornProductId === null && !groom.isOpen && dogState === "shown");

  const isBusy = turn?.status === "sending" || chat.isRestoring || profile.status === "loading";
  const send = (message: string, location?: PlaceSearchLocation) => {
    const trimmed = message.trim();
    if (!trimmed || isBusy) return;
    setText((current) => (current.trim() === trimmed ? "" : current)); // 다시 시도할 때 새로 쓰던 글은 남긴다
    window.scrollTo({ top: 0 }); // 휴대폰에서는 답변이 맨 위에 나온다
    if (isTouchDevice()) inputRef.current?.blur(); // 키보드를 내려 답변과 상품을 보여 준다
    setTalkPick(null);
    const preview = wornProductId && !tryOn.isLoading && tryOn.outfit && table?.some(row => row.fittings?.[wornProductId])
      ? { productId: wornProductId, sizeLabel: tryOn.outfit.sizeLabel } : undefined;
    setLocationError(null);
    void chat.send(trimmed, preview, location);
  };
  const sendFromChat = async (message: string) => {
    if (isBusy || locatingRef.current || !message.trim()) return;
    const previous = getTalk();
    const previousRequest = previousVenueRequest(previous.conversation.messages);
    if (!pet || !owner || !wantsPlaceSearch(message, previousRequest)) {
      send(message);
      return;
    }
    locatingRef.current = true;
    setLocating(true);
    setLocationError(null);
    try {
      const location = await resolvePlaceLocation(message, {
        search: searchLocations,
        gps: locateBrowser,
        defaultAddress: () => session?.userId ? defaultLocation(session.userId) : Promise.resolve(null),
        geocode: searchAddresses,
        fallback: SEOUL_FOREST_STATION,
      }, wantsPlaceSearch(message) ? undefined : previousRequest);
      const active = getTalk();
      if (currentOwner(pet.petId) === owner && active.petId === pet.petId
        && active.sessionId === previous.sessionId && active.turn === previous.turn) {
        send(message, location);
      }
    } catch (error) {
      setLocationError(error instanceof Error ? error.message : "현재 위치를 확인하지 못했어요.");
    } finally {
      locatingRef.current = false;
      setLocating(false);
    }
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
    <ShoppingReadOnly value={turn?.status === "sending"}>
    <div
      // 강아지가 칸을 넘어가도 이 안(data-dog-room)에서는 잘리지 않는다. 상품 창에 가 있을 때 화면을 돌리면 남는 옛 그림은 화면을 넓히지 않게 자른다(overflow-x-clip). 헤더 뒤까지 배경색을 채운다. 위쪽 여백은 ShopHeader의 글자 메뉴 헤더 높이와 같다
      data-dog-room className="relative -mt-[76px] flex flex-1 flex-col overflow-x-clip bg-(--tint) pt-[76px] transition-colors duration-500 motion-reduce:transition-none"
      // 흰 옷이면 배경이 순백이 되어 그 위의 반투명 흰색 버튼이 사라지므로 밝기를 0.96까지만 올린다
      style={{ "--tint": stageTint(wornHex) ?? "var(--personalized)" } as CSSProperties}
    >
      <div
        className={`group/flow mx-auto grid w-full max-w-[1440px] grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-4 px-4 py-6 lg:transition-[grid-template-columns] lg:duration-500 lg:motion-reduce:transition-none sm:px-6 lg:h-[max(640px,calc(100dvh-76px))] xl:gap-x-10 xl:px-[120px] ${turn ? `${TALK} ${PHONE_TALK}` : STAGE}`}
      >
        <section key={turn ? "talk" : "intro"} aria-label="펫 에이전트의 말" className={`z-10 min-h-0 min-w-0 ${turn ? `[grid-area:side] lg:[grid-area:talk] ${isTalkShown ? "" : PHONE_AWAY}` : "[grid-area:talk]"} ${APPEAR} ${HALO}`}>
          {turn ? (
            <TalkLog chat={chat} turn={turn} facts={facts} approvalNotice={approvalNotice} needsLogin={profile.status === "ready" && profile.needsLogin}
              onReply={sendFromChat} onRetry={() => chat.retry(sendFromChat)} onStartOver={startOver} onChangeFound={() => setChangedTurn(turn)} />
          ) : (
            <StageIntro petId={pet?.petId} onAskWeight={askWeight}
              isWearing={wornProductId !== null && !isFailed} dogState={dogState} notice={notice} isBusy={isBusy} onAsk={send}
              onExplore={pet ? chat.openStock : undefined} />
          )}
        </section>

        <div className="isolate flex min-h-0 min-w-0 flex-col [grid-area:dog]">
          <PetStage size={size} stageRef={stageRef} profile={profile} tryOn={tryOn}
            showTryOnBar={Boolean(turn)} actionsOnTop showTestPickers={false} onDogStateChange={setDogState}
            groom={groom} serviceShow={serviceShow} showGroomButton={!turn}
            isCompact={Boolean(turn)} />
        </div>

        {turn && (
          <div className="z-10 flex min-w-0 items-center [grid-area:bubble] lg:hidden">
            <TalkBubble turn={turn} replacement={replacementState(turn, chat.panel, approvalNotice)} isOpen={isTalkShown} hasChange={changedTurn === turn} onToggle={() => setTalkPick(!isTalkShown)} />
          </div>
        )}

        {turn ? (
          <aside key="bag" aria-label="맞춤 상품" className={`z-10 min-h-0 min-w-0 [grid-area:side] ${isTalkShown ? PHONE_AWAY : ""} ${APPEAR} ${HALO}`}>
            <BagPanel wearing={tryOn.isLoading ? null : tryOn} petName={petName} turn={turn}
              onSelect={chat.select} selectionNotice={chat.selectionNotice} onApprove={chat.approve} onReview={chat.refreshReplacement}
              isAllergyRegistered={pet !== null && pet.allergyStatus !== "unknown"} onAskAgain={() => send(chat.panelText)}
              answer={chat.panel} wornProductId={wornProductId} onTryOn={toggleWorn}
              foodId={feeding.foodId} onFeed={isStill || isFailed ? undefined : toggleFed}
              phone={{
                // 이름은 아래 상품 카드에 있어 빼고, 안내는 있을 때만 자리를 차지한다
                tryOnBar: <div data-compact className="group/try flex shrink-0 justify-center empty:hidden group-has-[form_input:focus]/flow:hidden lg:hidden"><TryOnBar tryOn={tryOn} /></div>,
              }} />
          </aside>
        ) : (
          <>
            {groom.isOpen && <GroomPanel groom={groom} className={`z-10 max-lg:[grid-area:strip] lg:[grid-area:side] ${APPEAR}`} />}
            <aside key="worn" aria-label="지금 입은 옷" className={`z-10 min-w-0 [grid-area:side] ${groom.isOpen ? "hidden" : APPEAR} ${HALO}`}>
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
            <div className={`z-10 min-w-0 [grid-area:strip] ${groom.isOpen ? "max-lg:hidden" : APPEAR}`}>
              <ClothesStrip clothes={found === "loading" ? found : clothes} emptyText={emptyHomeText(pet, "clothes")}
                wornProductId={wornProductId} onTryOn={toggleWorn} onAim={aimAt} />
            </div>
          </>
        )}

        <div className="z-10 mx-auto w-full max-w-[760px] [grid-area:bar]">
          <CommandBar prompt={petName ? `${petName}에게 말하기` : "펫 에이전트에게 말하기"} inputRef={inputRef}
            placeholder={turn ? undefined : `${petName ? `${petName}에게` : "펫 에이전트에게"} 말하거나 상품을 검색해 보세요`}
            text={text} onChange={setText} onSend={() => void sendFromChat(text)}
            onStop={turn?.status === "sending" ? stop : undefined} isBusy={isBusy || locating} />
          {(locating || locationError) && <p role="status" className="mt-1 text-center text-sm text-foreground-muted">
            {locating ? "업체 검색 기준 위치를 확인하고 있어요." : locationError}
          </p>}
          {!turn && (
            <Link href="/products" className="mx-auto mt-2 flex min-h-11 w-fit items-center px-4 text-[14px] font-medium text-brand underline decoration-brand/35 underline-offset-[5px] hover:decoration-brand sm:text-[15px] lg:-mb-3">
              전체 상품 보기
            </Link>
          )}
        </div>
      </div>
    </div>
    </ShoppingReadOnly>
  );
}
