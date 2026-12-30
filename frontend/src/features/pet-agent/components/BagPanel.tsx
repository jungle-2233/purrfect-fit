import { useState } from "react";
import { useProducts } from "@/entities/product/useProducts";
import { colorHex, hasTryOnColors, hasSaleColors, optionGroups, saleColors, splitSelection, wornOption } from "@/entities/product/wornOption";
import { pickWornOption } from "@/entities/product/wornProduct";
import { useClothStatus } from "../try-on/useClothStatus";
import type { useTryOn } from "../try-on/useTryOn";
import { useCartDialog } from "@/components/CartDialog";
import type { ShoppingProduct, RowPick, ShoppingRow, ShoppingTurnResponse } from "../types";
import { CartReplacementOptions } from "./CartReplacementOptions";
import { bagGroups, exclusionReason, needsPetAllergy, nextAction, regularCardNotice } from "../recommendationPanel";
import { checkedOption, firstPicks, pickable, picksOption, previewOf, wearLabel } from "../bag";
import type { Turn } from "../talkStore";
import { AllergyNotice } from "./AllergyNotice";
import { BagRow } from "./BagRow";
import { BagTotal } from "./BagTotal";
import { BagOrder } from "./BagOrder";
import { CheckOptions } from "./CheckOptions";
import { useBagAdd } from "../hooks/useBagAdd";

function emptyText(turn: Turn): string {
  if (turn.status === "answered" && turn.answer.result) {
    return nextAction(turn.answer) ?? "조건에 맞는 상품이 없어요.";
  }
  return "찾은 상품이 여기에 모여요.";
}

interface BagPanelProps {
  selectionNotice?: string | null;
  onSelect: (pick: RowPick) => void;
  onApprove: () => void;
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
}

function StockOffer({ answer, candidate, onApprove }: {
  answer: ShoppingTurnResponse; candidate: ShoppingRow["cards"][number]; onApprove: () => void;
}) {
  const offer = answer.replacement;
  if (!offer || offer.approved || candidate.productId !== offer.productId || candidate.bucket !== "recommended") return null;
  return (
    <CartReplacementOptions key={offer.optionId + offer.unitPrice} inline
      original={{ key: offer.sourceOptionId, label: "품절 상품", line: {
        productId: offer.sourceProductId, optionId: offer.sourceOptionId, option: "", quantity: offer.quantity,
      } }}
      candidates={[{ productId: candidate.productId, optionId: offer.optionId, label: candidate.name,
        unitPrice: offer.unitPrice, verdict: candidate.bucket, reason: answer.reply }]}
      session={answer} onConfirm={onApprove} />
  );
}

function StockRows({ stock, answer, onApprove, previewFor }: {
  stock: ShoppingRow; answer: ShoppingTurnResponse; onApprove?: () => void;
  previewFor: (item: ShoppingProduct) => React.ComponentProps<typeof BagRow>["preview"];
}) {
  return (
    <ul aria-label={stock.label} className="space-y-2.5">
      {stock.cards.map(item => (
        <BagRow key={item.productId} item={item} petId={answer.petId} stockVerdict={item.bucket}
          notice={stock.notices?.[item.productId]} needsCheck={item.bucket === "needs_check"}
          preview={item.bucket === "excluded" ? undefined : previewFor(item)}>
          {onApprove && <StockOffer answer={answer} candidate={item} onApprove={onApprove} />}
        </BagRow>
      ))}
    </ul>
  );
}

/** 대화 화면 오른쪽: 답변으로 받은 상품을 입히거나 먹여 보고, 골라서 한꺼번에 담는다. */
export function BagPanel({ wearing, petName, isAllergyRegistered, onAskAgain, turn, answer, wornProductId, onTryOn, foodId, onFeed, onSelect, onApprove, selectionNotice }: BagPanelProps) {
  const [checked, setChecked] = useState<string[] | null>(null); // 서버가 기억하지 않는 상품(확인이 필요한 상품)의 선택
  const [added, setAdded] = useState<string[]>([]); // 장바구니에 담아 체크를 푼 상품
  const { showAdded } = useCartDialog();
  const bag = useBagAdd();
  const [checkedIds, setCheckedIds] = useState<Record<string, string>>({}); // 옵션을 직접 고르는 상품에서 고른 옵션
  const [checkedParts, setCheckedParts] = useState<Record<string, ReturnType<typeof splitSelection>>>({}); // 색상·사이즈 중 하나만 고른 상태도 기억한다
  const [choices, setChoices] = useState<Record<string, { color: string; size: string }>>({});

  const table = answer?.table ?? [];
  const { stock, recommended, needsCheck, excluded, hasAllergyExclusion } = bagGroups(answer);
  const clothStatus = useClothStatus([...stock?.cards ?? [], ...recommended, ...needsCheck]
    .filter(({ category }) => previewOf(category) === "wear").map(({ productId }) => productId));
  const canAdd = pickable({ recommended, needsCheck });
  const rowOf = (id: string) => table.find(row => row.key !== "stock"
    && row.cards.some(c => c.productId === id && c.bucket === "recommended"));
  // 목록에서 빠지거나 판정이 바뀐 상품이 다시 나왔을 때 예전 체크가 살아나지 않게 한다.
  const current = checked?.filter(id => !rowOf(id) && canAdd.some(item => item.productId === id));
  if (current && current.length !== checked?.length) setChecked(current);
  const ids = [...table.flatMap(row => row.key === "stock" ? [] : row.selectedIds),
    ...(current ?? (table.length ? [] : firstPicks(answer)))].filter(id => !added.includes(id));
  const chosen = canAdd.filter(({ productId }) => ids.includes(productId));
  const catalog = useProducts(recommended.map(item => item.productId).filter(hasTryOnColors));
  const details = new Map(catalog.products.map(item => [item.productId, item]));
  function selection(item: ShoppingProduct) {
    const id = item.productId;
    const active = id === wornProductId && wearing?.outfit ? wearing : null;
    const color = active?.color ?? choices[id]?.color ?? "";
    const size = active?.outfit?.sizeLabel ?? choices[id]?.size ?? item.size.recommendedSizeLabel ?? "";
    const product = details.get(id);
    const available = product ? saleColors(product, size) : [];
    return {
      color: available.includes(color) ? color : "", size,
      choices: available.map(name => ({ name, hex: colorHex(id, name) })),
      choose(value: string) {
        setChoices(prev => ({ ...prev, [id]: { color: value, size } }));
        if (active && value) active.pickColor(value);
      },
    };
  }
  const checking = chosen.filter(item => needsCheck.includes(item) || picksOption(item));
  const checkCatalog = useProducts(checking.map(item => item.productId));
  const checkOf = ({ productId, size }: ShoppingProduct) => {
    const product = checkCatalog.products.find(one => one.productId === productId);
    const option = product && !product.soldOut ? checkedOption(product.options, size.recommendedSizeId, checkedIds[productId]) : null;
    if (!product || product.soldOut || product.options.length < 2 || !hasSaleColors(product)) return { product, option };
    const parts = checkedParts[productId] ?? splitSelection(option?.name);
    const [colors, sizes] = optionGroups(product, parts).map(({ buttons }, index) => buttons.map(button => ({
      name: button.value, hex: button.hex, status: button.status, pressed: button.pressed,
      // 다시 누르면 풀려서, 품절로 막힌 다른 조합도 고를 수 있다.
      choose() {
        const next = button.pressed ? { ...parts, [index ? "size" : "color"]: undefined } : button.next;
        setCheckedParts(prev => ({ ...prev, [productId]: next }));
        setCheckedIds(prev => ({ ...prev, [productId]: button.pressed ? "" : button.option?.optionId ?? "" }));
      },
    })));
    const variant = { color: parts.color ?? "", size: parts.size ?? "", choices: colors,
      choose: (color: string) => colors.find(({ name }) => name === color)?.choose() };
    return { product, option, sizes, variant };
  };
  const options = new Map([...checking.map(item => [item.productId, checkOf(item).option?.name ?? ""] as const),
    ...chosen.filter(item => !checking.includes(item) && hasTryOnColors(item.productId)).map(item => {
    const { color, size } = selection(item);
    const product = details.get(item.productId);
    return [item.productId, catalog.ready && product ? wornOption(product, color, size) : ""] as const;
  })]);
  const missing = chosen.find(item => options.get(item.productId) === "");
  const garments = chosen.filter(item => item.category === "clothes" && !checking.includes(item));
  const orderGarment = garments.length === 1 ? garments[0] : undefined;
  const previewOnly = catalog.products.some(item => options.has(item.productId) && !hasSaleColors(item));
  const prompt = !missing ? "" : checking.includes(missing) ? checkPrompt(missing) : !catalog.ready ? "옵션 확인 중…" : catalog.error ? "옵션 확인 실패"
    : selection(missing).choices.length ? "색상을 골라 주세요" : `${missing.name} 구매 옵션 없음`;
  function checkPrompt(item: ShoppingProduct) {
    const { product } = checkOf(item);
    if (!product && !checkCatalog.ready) return "옵션 확인 중…";
    if (checkCatalog.error) return "옵션 확인 실패";
    if (!product || product.soldOut) return `${item.name} 구매 옵션 없음`;
    return hasSaleColors(product) ? "색상과 사이즈를 골라 주세요" : `${product.option === "사이즈" ? "사이즈를" : "옵션을"} 골라 주세요`;
  }
  const isEmpty = !stock?.cards.length && !recommended.length && !needsCheck.length;
  const allergyNotice = <AllergyNotice petName={petName ?? "우리 아이"} isRegistered={isAllergyRegistered}
    isBusy={turn.status === "sending"} onAskAgain={onAskAgain} />;
  const stockNeedsAllergy = stock?.cards.some(needsPetAllergy);

  function togglePreview(id: string) {
    // 다른 옷으로 바꿔도 직전에 입힌 색상과 사이즈로 담는다.
    if (wornProductId && hasTryOnColors(wornProductId) && wearing?.outfit && wearing.color) {
      const current = { color: wearing.color, size: wearing.outfit.sizeLabel };
      setChoices(prev => ({ ...prev, [wornProductId]: current }));
    }
    onTryOn(id);
    const saved = choices[id];
    if (id !== wornProductId && saved) {
      pickWornOption({ color: saved.color, sizeLabel: saved.size });
    }
  }

  const previewFor = (item: ShoppingProduct) => {
    const { category, productId } = item;
    const kind = previewOf(category);
    if (kind === "wear") {
      const isOn = productId === wornProductId;
      const status = clothStatus[productId];
      const label = wearLabel(isOn, status);
      return label ? { isOn, label, toggle: !isOn && status === "making" ? undefined : () => togglePreview(productId) } : undefined;
    }
    if (kind === "eat" && onFeed) {
      const isOn = productId === foodId;
      return { isOn, label: isOn ? "그만 먹이기" : "먹여보기", toggle: () => onFeed(item) };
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
    else if (turn.status === "sending") return;
    else if (isPicked) onSelect({ key: row.key, productId: id, isPicked });
    else unselect(id);
    setAdded(now => now.filter(one => one !== id));
  };
  const row = (item: ShoppingProduct) => ({
    item, petId: answer!.petId, preview: previewFor(item),
    fitting: wearing?.productId === item.productId && table.some(r => r.fittings?.[item.productId])
      ? wearing.sizeText?.short : undefined,
    pick: canAdd.includes(item) ? { isPicked: ids.includes(item.productId), toggle: () => toggle(item.productId) } : undefined,
  });

  const optionRow = (item: ShoppingProduct, isCheck = false) => {
    const { product, option, sizes, variant } = checkOf(item);
    return (
      <BagRow key={item.productId} {...row(item)} variant={variant} needsCheck={isCheck}
        notice={isCheck ? regularCardNotice(answer, item.productId) : undefined}>
        {product && checking.includes(item) && <CheckOptions product={product} sizes={sizes} choice={option?.optionId}
          onSelect={(optionId) => setCheckedIds(prev => ({ ...prev, [item.productId]: optionId }))} />}
      </BagRow>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3" aria-busy={turn.status === "sending"}>
      <h2 className="shrink-0 text-[22px] font-bold leading-[1.3] tracking-[-0.03em] text-foreground">
        {petName ? `${petName} 맞춤 상품` : "맞춤 상품"}
      </h2>
      {selectionNotice && <p role="status" className="text-[13px] text-foreground-muted">{selectionNotice}</p>}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto scroll-fade">
        {stockNeedsAllergy && allergyNotice}
        {stock && answer && <StockRows stock={stock} answer={answer} previewFor={previewFor}
          onApprove={turn.status === "answered" ? onApprove : undefined} />}
        {turn.status === "sending" && !answer ? (
          <div aria-hidden className="space-y-2.5">
            {[0, 1, 2].map((index) => <div key={index} className="skeleton-shimmer h-[104px] rounded-[22px]" />)}
          </div>
        ) : isEmpty ? (
          <p className="rounded-[22px] bg-white/55 p-5 text-[14px] leading-[1.6] text-foreground-muted">
            {emptyText(turn)}
          </p>
        ) : null}
        {recommended.length > 0 && (
          <section className="space-y-2">
            {hasAllergyExclusion && <h3 className="text-[14px] font-bold">추천 상품</h3>}
            <ul aria-label="추천 상품" className="space-y-2.5">
              {recommended.map((item) => picksOption(item) ? optionRow(item) : <BagRow key={item.productId} {...row(item)}
                variant={hasTryOnColors(item.productId) ? selection(item) : undefined} />)}
            </ul>
          </section>
        )}
        {needsCheck.length > 0 && (
          <section className="space-y-3 pt-1">
            <h3 className="text-[14px] font-bold text-warn">확인이 필요한 상품</h3>
            {!stockNeedsAllergy && needsCheck.some(needsPetAllergy) && allergyNotice}
            <ul className="space-y-2.5">{needsCheck.map((item) => optionRow(item, true))}</ul>
          </section>
        )}
        {excluded.length > 0 && (
          <details
            key={excluded.map(item => item.productId).join(",")}
            className="rounded-[22px] bg-white/55 p-4 text-[13px]"
          >
            <summary className="cursor-pointer font-bold">{hasAllergyExclusion ? "제외 상품" : "추천하지 않은 상품"} {excluded.length}개</summary>
            <ul className="mt-2 space-y-2">
              {excluded.map((item) => <li key={item.productId}>{item.name} · {exclusionReason(item)}</li>)}
            </ul>
          </details>
        )}
        {orderGarment && options.get(orderGarment.productId) !== "" && (
          <BagOrder key={JSON.stringify([answer?.petId, orderGarment.productId, options.get(orderGarment.productId)])}
            garment={orderGarment} optionName={options.get(orderGarment.productId)} />
        )}
      </div>
      {canAdd.length > 0 && (
        <div className="shrink-0 space-y-2 rounded-[22px] bg-white/60 p-3">
          <BagTotal chosen={chosen} options={options} />
          {previewOnly && <p className="text-sm">사이즈만 판매하는 상품의 색상은 입혀보기 전용이에요.</p>}
          {(catalog.error || checkCatalog.error) && <button type="button" onClick={catalog.error ? catalog.retry : checkCatalog.retry}>상품 옵션 다시 불러오기</button>}
          <button
            type="button"
            disabled={!bag.ready || !!missing || chosen.length === 0}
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
            className="h-11 w-full rounded-full bg-brand text-[14px] font-bold text-white transition enabled:hover:bg-brand-hover disabled:bg-white/60 disabled:text-foreground-muted"
          >
            {prompt || (chosen.length ? `${chosen.length}개 장바구니에 담기` : "담을 상품을 골라 주세요")}
          </button>
          {bag.problem && <p role="alert" className="px-1 text-[13px] text-danger">{bag.problem}</p>}
        </div>
      )}
    </div>
  );
}
