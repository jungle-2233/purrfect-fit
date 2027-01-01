import { useState } from "react";
import { useProducts } from "@/entities/product/useProducts";
import { colorHex, hasTryOnColors, hasSaleColors, optionGroups, saleColors, splitSelection, wornOption } from "@/entities/product/wornOption";
import { pickWornOption } from "@/entities/product/wornProduct";
import { useClothStatus } from "../try-on/useClothStatus";
import { fittingText } from "../try-on/sizeText";
import type { useTryOn } from "../try-on/useTryOn";
import { useCartDialog } from "@/components/CartDialog";
import type { ReplacementConfirmation, ShoppingProduct, ShoppingRow, RowPick, ShoppingTurnResponse } from "../types";
import { bagGroups, emptyBagText, needsPetAllergy, regularCardNotice } from "../recommendationPanel";
import { canWear, cardTap, firstPicks, nextWorn, pickable, picksOption, previewOf, sizedOption, sizeLabelOf, tastedIn, wearLabel, type Tasted } from "../bag";
import type { Turn } from "../talkStore";
import { AllergyNotice } from "./AllergyNotice";
import { BagRow } from "./BagRow";
import { BagTabs } from "./BagTabs";
import { BagTotal } from "./BagTotal";
import { BagOrder } from "./BagOrder";
import { CheckGroup } from "./CheckGroup";
import { CheckOptions } from "./CheckOptions";
import { ExcludedList } from "./ExcludedList";
import { RecommendedGroup } from "./RecommendedGroup";
import { StockRows } from "./StockRows";
import { useBagAdd } from "../hooks/useBagAdd";

interface BagPanelProps {
  selectionNotice?: string | null;
  onSelect: (pick: RowPick) => void;
  onApprove: (offer: ReplacementConfirmation) => void;
  onReview: () => Promise<void>;
  wearing: ReturnType<typeof useTryOn> | null;
  petName: string | null;
  isAllergyRegistered: boolean;
  /** 알레르기를 등록한 뒤 같은 질문으로 다시 추천받는다 */
  onAskAgain: () => void;
  turn: Turn;
  answer: ShoppingTurnResponse | null;
  wornProductId: string | null;
  onTryOn: (productId: string) => void;
  /** 지금 먹고 있는 상품 */
  foodId?: string;
  /** 애니메이션을 줄인 사람에게는 먹는 동작이 안 보이므로 없다 */
  onFeed?: (item: ShoppingProduct) => void;
  /** 휴대폰에서는 강아지 칸이 작아 사이즈·색상 칸을 상품 쪽에 놓는다 */
  phone: { tryOnBar: React.ReactNode };
}

/** 대화 화면 오른쪽: 답변으로 받은 상품을 입히거나 먹여 보고, 골라서 한꺼번에 담는다. */
export function BagPanel({ wearing, petName, isAllergyRegistered, onAskAgain, turn, answer, wornProductId, onTryOn, foodId, onFeed, onSelect, onApprove, onReview, selectionNotice, phone }: BagPanelProps) {
  const [checked, setChecked] = useState<string[] | null>(null); // 서버가 기억하지 않는 상품(확인이 필요한 상품)의 선택
  const [tapped, setTapped] = useState<string[]>([]); // 카드를 누른 순서
  const [tasted, setTasted] = useState<Tasted>({ result: null, ids: [] }); // 이 답변에서 누른 음식
  const [added, setAdded] = useState<string[]>([]); // 장바구니에 담아 체크를 푼 상품
  const { showAdded } = useCartDialog();
  const bag = useBagAdd();
  const [checkedIds, setCheckedIds] = useState<Record<string, string>>({}); // 옵션을 직접 고르는 상품에서 고른 옵션
  const [checkedParts, setCheckedParts] = useState<Record<string, ReturnType<typeof splitSelection>>>({}); // 색상·사이즈 중 하나만 고른 상태도 기억한다
  const [choices, setChoices] = useState<Record<string, { color?: string; size?: string }>>({});

  const table = answer?.table ?? [];
  const { stock, recommended, needsCheck } = bagGroups(answer);
  const clothStatus = useClothStatus([...stock?.cards ?? [], ...recommended, ...needsCheck]
    .filter(({ category }) => previewOf(category) === "wear").map(({ productId }) => productId));
  const canAdd = pickable({ recommended, needsCheck });
  const rowOf = (id: string) => table.find(row => row.key !== "stock"
    && row.cards.some(c => c.productId === id && c.bucket === "recommended"));
  // 목록에서 빠지거나 판정이 바뀐 상품이 다시 나왔을 때 예전 체크가 살아나지 않게 한다.
  const current = checked?.filter(id => !rowOf(id) && canAdd.some(item => item.productId === id));
  if (turn.status !== "sending" && current && current.length !== checked?.length) setChecked(current);
  const ids = [...table.flatMap(row => row.key === "stock" ? [] : row.selectedIds),
    ...(current ?? (table.length ? [] : firstPicks(answer)))].filter(id => !added.includes(id));
  const chosen = canAdd.filter(({ productId }) => ids.includes(productId));
  const catalog = useProducts(recommended.filter(item => hasTryOnColors(item.productId) || !picksOption(item)).map(item => item.productId));
  const details = new Map(catalog.products.map(item => [item.productId, item]));
  /** 직접 고른 사이즈. 입혀 보기와 카드 중 어디서 골라도 판정과 담을 옵션이 이 값을 함께 쓴다. */
  const sizeOf = (id: string) => (wearing?.productId === id ? wearing.chosenSize : null) ?? choices[id]?.size;
  function setSize(id: string, size?: string) {
    setChoices(prev => ({ ...prev, [id]: { ...prev[id], size } }));
    if (wearing?.productId !== id) return;
    wearing.pickSize(wearing.outfit?.item.sizes.some(({ sizeLabel }) => sizeLabel === size) ? size! : null);
  }
  function selection(item: ShoppingProduct) {
    const id = item.productId;
    const active = id === wornProductId && wearing?.outfit ? wearing : null;
    const color = active?.color ?? choices[id]?.color ?? "";
    const size = sizeOf(id) ?? item.size.recommendedSizeLabel ?? "";
    const product = details.get(id);
    const available = product ? saleColors(product, size) : [];
    return {
      color: available.includes(color) ? color : "", size,
      choices: available.map(name => ({ name, hex: colorHex(id, name) })),
      choose(value: string) {
        setChoices(prev => ({ ...prev, [id]: { ...prev[id], color: value } }));
        if (active && value) active.pickColor(value);
      },
    };
  }
  const checking = chosen.filter(item => needsCheck.includes(item) || picksOption(item));
  const checkCatalog = useProducts(checking.map(item => item.productId));
  const checkOf = ({ productId, size }: ShoppingProduct) => {
    const product = checkCatalog.products.find(one => one.productId === productId);
    const option = product && !product.soldOut ? sizedOption(product, size.recommendedSizeId, sizeOf(productId), checkedIds[productId]) : null;
    if (!product || product.soldOut || product.options.length < 2 || !hasSaleColors(product)) return { product, option };
    const initial = sizedOption(product, size.recommendedSizeId);
    const parts = { ...(checkedParts[productId] ?? splitSelection(initial?.name)) };
    parts.size = sizeOf(productId) ?? parts.size;
    const picked = product.options.find(({ name, stock }) => {
      const { color, size: label } = splitSelection(name);
      return stock > 0 && color && label && color === parts.color && label === parts.size;
    }) ?? null;
    const [colors, sizes] = optionGroups(product, parts).map(({ buttons }, index) => buttons.map(button => ({
      name: button.value, hex: button.hex, status: button.status, pressed: button.pressed,
      // 다시 누르면 풀려서, 품절로 막힌 다른 조합도 고를 수 있다.
      choose() {
        const next = button.pressed ? { ...parts, [index ? "size" : "color"]: undefined } : button.next;
        setCheckedParts(prev => ({ ...prev, [productId]: next }));
        if (index) setSize(productId, next.size);
      },
    })));
    const variant = { color: parts.color ?? "", size: parts.size ?? "", choices: colors,
      choose: (color: string) => colors.find(({ name }) => name === color)?.choose() };
    return { product, option: picked, sizes, variant };
  };
  const options = new Map([...checking.map(item => [item.productId, checkOf(item).option?.name ?? ""] as const),
    ...chosen.filter(item => !checking.includes(item) && (hasTryOnColors(item.productId)
      || (sizeOf(item.productId) ?? item.size.recommendedSizeLabel) !== item.size.recommendedSizeLabel)).map(item => {
    const { color, size } = selection(item);
    const product = details.get(item.productId);
    if (!hasTryOnColors(item.productId)) {
      const option = product && !product.soldOut ? sizedOption(product, item.size.recommendedSizeId, size) : null;
      return [item.productId, option?.name ?? ""] as const;
    }
    return [item.productId, catalog.ready && product ? wornOption(product, color, size) : ""] as const;
  })]);
  const missing = chosen.find(item => options.get(item.productId) === "");
  const garments = chosen.filter(item => item.category === "clothes" && !checking.includes(item));
  const orderGarment = garments.length === 1 ? garments[0] : undefined;
  const previewOnly = catalog.products.some(item => options.has(item.productId) && hasTryOnColors(item.productId) && !hasSaleColors(item));
  const prompt = !missing ? "" : checking.includes(missing) ? checkPrompt(missing) : !catalog.ready ? "옵션 확인 중…" : catalog.error ? "옵션 확인 실패"
    : selection(missing).choices.length ? "색상을 골라 주세요" : `${missing.name} ${selection(missing).size} 사이즈는 지금 살 수 없어요`;
  function checkPrompt(item: ShoppingProduct) {
    const { product } = checkOf(item);
    if (!product && !checkCatalog.ready) return "옵션 확인 중…";
    if (checkCatalog.error) return "옵션 확인 실패";
    if (!product || product.soldOut) return `${item.name} 구매 옵션 없음`;
    return hasSaleColors(product) ? "색상과 사이즈를 골라 주세요" : `${product.option === "사이즈" ? "사이즈를" : "옵션을"} 골라 주세요`;
  }
  const allergyNotice = <AllergyNotice petName={petName ?? "우리 아이"} isRegistered={isAllergyRegistered}
    isBusy={turn.status === "sending"} onAskAgain={onAskAgain} />;

  function togglePreview(id: string) {
    // 다른 옷으로 바꿔도 직전에 입힌 색상과 사이즈로 담는다.
    if (wornProductId && wearing?.productId === wornProductId && wearing.outfit && wearing.color) {
      const current = { color: wearing.color, size: sizeOf(wornProductId) };
      setChoices(prev => ({ ...prev, [wornProductId]: current }));
    }
    onTryOn(id);
    const saved = choices[id];
    if (id !== wornProductId && saved) {
      pickWornOption({ color: saved.color ?? null, sizeLabel: saved.size ?? null });
    }
  }

  const previewFor = (item: ShoppingProduct) => {
    const { category, productId } = item;
    const kind = previewOf(category);
    if (kind === "wear") {
      const isOn = productId === wornProductId;
      const status = clothStatus[productId];
      const label = wearLabel(isOn, status);
      return label === null ? undefined : { isOn, label, toggle: isOn || canWear(status, wornProductId !== null) ? () => togglePreview(productId) : undefined };
    }
    if (kind === "eat" && onFeed) {
      const isOn = productId === foodId;
      return { isOn, label: isOn ? "먹는 중" : "", toggle: () => onFeed(item) };
    }
  };
  // 두 번 검색해 여러 품목에 함께 있는 상품도 한 번에 푼다.
  const unselect = (id: string) => table.forEach(({ key, selectedIds }) => {
    if (key !== "stock" && selectedIds.includes(id)) onSelect({ key, productId: id, isPicked: false });
  });
  const toggle = (id: string) => {
    const isPicked = !ids.includes(id);
    const row = rowOf(id);
    if (!row) setChecked(now => isPicked ? [...(now ?? ids), id] : (now ?? ids).filter(one => one !== id));
    else if (isPicked) onSelect({ key: row.key, productId: id, isPicked });
    else unselect(id);
    setAdded(now => now.filter(one => one !== id));
  };
  const tap = (item: ShoppingProduct) => {
    const id = item.productId;
    if (turn.status === "sending") return;
    const preview = previewFor(item);
    // 방금 눌렀는데 입히지 못한 옷은 다시 누르면 선택을 푼다
    const hasFailed = tapped.at(-1) === id && !!wearing?.failure;
    const clothes = chosen.filter(({ category }) => previewOf(category) === "wear").map(({ productId }) => productId);
    const isWear = previewOf(item.category) === "wear";
    const result = answer?.result ?? null, foods = tastedIn(tasted, result);
    const next = cardTap({ isPicked: ids.includes(id), isOn: !!preview?.isOn, canPreview: !!preview?.toggle && !hasFailed,
      isUntried: isWear ? !clothes.some(one => one === wornProductId) : !foods.includes(id) });
    setTapped(prev => [...prev.filter(one => one !== id), id]);
    if (!isWear) setTasted({ result, ids: [...foods, id] });
    if (next.pick) toggle(id);
    if (!next.preview) return;
    const other = isWear && preview?.isOn ? nextWorn(clothes, tapped, id) : null;
    if (other) togglePreview(other);
    else preview?.toggle?.();
  };
  /** 담을 사이즈의 판정을 보여 준다. 아직 정하지 않았으면 입힌 사이즈나 가장 가까운 사이즈로 본다 */
  const fittingOf = ({ productId, size }: ShoppingProduct, judged?: ShoppingRow) => {
    const worn = wearing?.productId === productId && wearing.outfit && !wearing.isLoading ? wearing : null;
    // 서버는 치수가 바뀐 대화에서만 부위별 판정을 함께 보낸다. 없으면 입힐 때 받은 판정을 쓴다
    const verdict = judged?.fittings?.[productId] ?? worn?.verdict;
    const label = sizeOf(productId) || size.recommendedSizeLabel || worn?.outfit?.sizeLabel || size.closestSizeLabel;
    return verdict && label ? fittingText(verdict, label, judged?.chestCm, judged?.previousChest)?.badge : undefined;
  };
  const row = (item: ShoppingProduct, active?: ShoppingRow, bucket: "recommended" | "needs_check" = "recommended") => {
    const judged = active ?? table.find(row => row.key !== "stock" &&
      row.cards.some(card => card.productId === item.productId && card.bucket === bucket));
    return {
      item, petId: answer!.petId, preview: previewFor(item), judged, measurements: answer?.measurements,
      fitting: fittingOf(item, judged),
      pick: canAdd.includes(item) ? { isPicked: ids.includes(item.productId), toggle: () => tap(item) } : undefined,
    };
  };

  const optionRow = (item: ShoppingProduct, active?: ShoppingRow, isCheck = false) => {
    const { product, option, sizes, variant } = checkOf(item);
    return (
      <BagRow key={item.productId} {...row(item, active, isCheck ? "needs_check" : "recommended")} variant={variant} needsCheck={isCheck}
        notice={isCheck ? regularCardNotice(answer, item.productId) : undefined}>
        {product && checking.includes(item) && <CheckOptions product={product} sizes={sizes} choice={option?.optionId}
          onSelect={(optionId) => {
            setCheckedIds(prev => ({ ...prev, [item.productId]: optionId }));
            const next = product.options.find(one => one.optionId === optionId);
            if (item.category === "clothes" && next) setSize(item.productId, sizeLabelOf(product, next));
          }} />}
      </BagRow>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 max-lg:gap-2" aria-busy={turn.status === "sending"}>
      <h2 className="shrink-0 text-[22px] font-bold leading-[1.3] tracking-[-0.03em] text-foreground">
        {petName ? `${petName} 맞춤 상품` : "맞춤 상품"}
      </h2>
      {canAdd.length > 0 && (
        <p className="-mt-1 shrink-0 text-[14px] text-foreground-muted max-lg:hidden">
          {canAdd.some(({ category }) => previewOf(category) === "wear") ? "옷을 누르면 입어 보고, 고른 옷을 함께 담아요" : "상품을 누르면 골라서 함께 담아요"}
        </p>
      )}
      <BagTabs key={answer?.sessionId} turn={turn} answer={answer} chosen={chosen} notice={selectionNotice}
        order={orderGarment && options.get(orderGarment.productId) !== "" && (
          <BagOrder key={JSON.stringify([answer?.petId, orderGarment.productId, options.get(orderGarment.productId)])}
            garment={orderGarment} optionName={options.get(orderGarment.productId)} />
        )}>
        {({ stock, recommended, needsCheck, excluded, hasAllergyExclusion }, active) => <>
        {stock?.cards.some(needsPetAllergy) && allergyNotice}
        {answer && <StockRows stock={stock} answer={answer} previewFor={previewFor}
          busy={turn.status === "sending"} onApprove={onApprove} onReview={onReview} />}
        {turn.status === "sending" && !answer ? (
          <div aria-hidden className="space-y-2.5">
            {[0, 1, 2].map((index) => <div key={index} className="skeleton-shimmer h-[104px] rounded-[22px]" />)}
          </div>
        ) : !stock?.cards.length && !recommended.length && !needsCheck.length ? (
          <p className="rounded-[22px] bg-white/55 p-5 text-[14px] leading-[1.6] text-foreground-muted">
            {emptyBagText(turn)}
          </p>
        ) : null}
        {recommended.length > 0 && (
          <RecommendedGroup count={recommended.length}>
            {recommended.map((item) => picksOption(item) ? optionRow(item, active) : <BagRow key={item.productId} {...row(item, active)}
              variant={hasTryOnColors(item.productId) ? selection(item) : undefined} />)}
          </RecommendedGroup>
        )}
        {needsCheck.length > 0 && (
          <CheckGroup items={needsCheck} startsOpen={!recommended.length}
            pickedCount={needsCheck.filter(({ productId }) => ids.includes(productId)).length}
            notice={!stock?.cards.some(needsPetAllergy) && needsCheck.some(needsPetAllergy) && allergyNotice}
            shortNotice={isAllergyRegistered ? "다시 추천받을 수 있어요" : "알레르기 등록이 필요해요"}>
            {(item) => optionRow(item, active, true)}
          </CheckGroup>
        )}
        {excluded.length > 0 && (
          <ExcludedList key={excluded.map(item => item.productId).join(",")} items={excluded} title={hasAllergyExclusion ? "제외 상품" : "추천하지 않은 상품"} />
        )}
        </>}
      </BagTabs>
      {phone.tryOnBar}
      {canAdd.length > 0 && (
        <div className={`shrink-0 space-y-2 rounded-[22px] bg-white/60 p-3 max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:gap-x-3 max-lg:gap-y-2 max-lg:space-y-0 max-lg:p-2 max-lg:group-has-[form_input:focus]/flow:hidden ${chosen.length ? "" : "max-lg:hidden"}`}>
          <BagTotal chosen={chosen} options={options} />
          {previewOnly && <p className="text-sm max-lg:basis-full">사이즈만 판매하는 상품의 색상은 입혀보기 전용이에요.</p>}
          {(catalog.error || checkCatalog.error) && <button type="button" onClick={catalog.error ? catalog.retry : checkCatalog.retry}>상품 옵션 다시 불러오기</button>}
          <button
            type="button"
            disabled={turn.status === "sending" || !bag.ready || !!missing || chosen.length === 0}
            aria-busy={bag.isAdding}
            onClick={async () => {
              const lines = await bag.add(chosen, options);
              if (!lines.length) return;
              const done = lines.map(({ productId }) => productId);
              // 그대로 두면 같은 상품을 또 담게 된다. 못 담은 상품은 남겨 다시 고르지 않게 한다.
              setAdded((now) => [...now, ...done]);
              setChecked((now) => (now ?? ids).filter((id) => !done.includes(id)));
              done.forEach(unselect);
              showAdded(lines);
            }}
            className="h-11 w-full rounded-full bg-brand text-[14px] max-lg:w-auto max-lg:min-w-[176px] max-lg:flex-1 font-bold text-white transition enabled:hover:bg-brand-hover disabled:bg-white/60 disabled:text-foreground-muted"
          >
            {prompt || (chosen.length ? `${chosen.length}개 장바구니에 담기` : "담을 상품을 골라 주세요")}
          </button>
          {bag.problem && <p role="alert" className="px-1 text-[13px] text-danger max-lg:basis-full">{bag.problem}</p>}
        </div>
      )}
    </div>
  );
}
