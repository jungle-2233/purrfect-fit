"use client";

import Link from "next/link";
import { useContext, useEffect, useState } from "react";
import { ColorSizePicker } from "@/components/ColorSizePicker";
import { useCartDialog } from "@/components/CartDialog";
import { fetchProductClothes, type ProductCloth } from "@/components/dog-3d/productClothes";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import type { PurchaseProduct } from "@/entities/product/api";
import type { Recommendation } from "@/entities/product/recommendation";
import { hasSaleColors, splitSelection } from "@/entities/product/wornOption";
import { withParticle } from "@/lib/particle";
import { useProductConclusion } from "../hooks/useProductConclusion";
import { PageProfile } from "../pageProfile";
import { stageTint } from "../stageTint";
import { startSize } from "../startSize";
import { ClothesBuyCard } from "./ClothesBuyCard";
import { PointRow } from "./ProductDialog";
import { StageDog } from "./StageDog";

type ClothesStageProps = { item: PurchaseProduct; recommendation?: Recommendation };

/** 옷 상세의 첫 화면. 상품 창에서 보던 콩이와 판정이 그대로 이어진다. 헤더 뒤까지 옷 색으로 채운다. */
export function ClothesStage(props: ClothesStageProps) {
  return <PageProfile value={useDogProfile()}><Stage {...props} /></PageProfile>;
}

function Stage({ item, recommendation }: ClothesStageProps) {
  const profile = useContext(PageProfile);
  const dog = profile.status === "ready" ? profile.dog : null;
  const [picked, setPicked] = useState<string | null>(null);
  const { hideAdded } = useCartDialog();
  const pickedOption = item.options.find(({ optionId }) => optionId === picked);
  const wantedSizeId = recommendation?.petId === dog?.petId ? recommendation?.sizeId : undefined;
  const { conclusion, recommendedSizeId, size, verdict } = useProductConclusion(item, pickedOption?.sizeId ?? wantedSizeId);
  const { title, points, role, link } = conclusion;

  const start = startSize(recommendation, {
    isLoading: profile.status === "loading" || role === "status",
    petId: dog?.petId ?? null,
    recommendedSizeId,
    stillFits: size?.sizeId === wantedSizeId && size?.verdict === "fit",
  });
  const needsColor = hasSaleColors(item);
  // 직접 고르기 전에는 살 수 있는 추천 사이즈를, 옵션이 하나뿐이면 그 옵션을 골라 둔다.
  const option = pickedOption ?? (needsColor ? undefined : item.options.find(({ sizeId, stock }) =>
    stock > 0 && (item.options.length === 1 || (sizeId !== null && sizeId === start.sizeId))));
  const variant = needsColor ? splitSelection(option?.name) : {};
  const isSized = item.option === "사이즈";

  const [clothes, setClothes] = useState<ProductCloth[]>([]);
  useEffect(() => {
    let ignore = false;
    fetchProductClothes(item.productId).then((found) => !ignore && setClothes(found.clothes), () => {});
    return () => {
      ignore = true;
    };
  }, [item.productId]);
  const cloth = clothes.find(({ color }) => color === variant.color) ?? clothes[0];

  function pick(optionId: string) {
    hideAdded();
    setPicked(optionId);
  }

  const note = role === "alert" ? "새로고침해 주세요." : conclusion.note;
  // 로그인하면 보던 상품으로 돌아온다.
  const href = link?.href.startsWith("/login") ? `/login?next=/products/${item.productId}` : link?.href;

  return (
    <div className="-mt-[76px] bg-personalized pt-[76px] transition-colors duration-500 motion-reduce:transition-none" style={{ backgroundColor: stageTint(cloth?.hex) }}>
      <div className="mx-auto max-w-[1440px] px-4 pt-3 pb-20 sm:px-6 lg:pb-28 xl:px-[120px]">
        <Link href="/pet-agent" className="inline-flex min-h-11 items-center rounded-full bg-white/65 px-[18px] text-[14px] font-bold hover:bg-white">
          <span aria-hidden className="mr-1">←</span>{dog ? `${withParticle(dog.name, "과", "와")} 대화로` : "펫 에이전트로"}
        </Link>
        <div className="mt-5 grid grid-cols-[minmax(0,1fr)] items-center gap-8 md:grid-cols-2 lg:mt-0 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)_minmax(0,320px)]">
          {/* 좁은 화면에서는 콩이를 먼저 보여 준다. */}
          <div className="space-y-6 max-md:order-1 md:max-lg:col-span-2">
            <div className="break-keep wrap-anywhere">
              <h1 className={title[1] ? "text-[15px] text-foreground-muted" : "text-[30px] leading-[1.25] font-extrabold tracking-[-0.03em]"}>{item.name}</h1>
              {title[1] && (
                <p role={role} className="mt-1.5 text-[36px] leading-[1.2] font-extrabold tracking-[-0.03em] xl:text-[44px]">{title[0]}<br />{title[1]}</p>
              )}
            </div>
            {start.notice && <p role="status" className="rounded-[18px] bg-white/65 px-4 py-3 text-[14px] leading-[1.5] break-keep">{start.notice}</p>}
            {points.length > 0 && <ul className="space-y-3">{points.map((point) => <PointRow key={point.text} {...point} />)}</ul>}
            {(note || link) && (
              <p className="text-[13px] leading-[1.6] break-keep text-foreground-muted">
                {note}{" "}
                {link && href && <Link href={href} className={points.length > 0
                  ? "font-bold whitespace-nowrap text-foreground underline underline-offset-[3px]"
                  : "inline-flex min-h-12 items-center rounded-full bg-brand px-6 text-[15px] font-bold text-white hover:bg-brand-hover"}>{link.text}</Link>}
              </p>
            )}
          </div>
          <div className="flex min-w-0 flex-col items-center gap-4">
            <div className="relative h-[340px] w-full max-w-[600px] lg:h-[540px]">
              <StageDog cloth={cloth} photo={item.imageUrl} name={item.name}
                sizeLabel={variant.size ?? size?.sizeLabel ?? option?.name} productVerdict={verdict} verdict={size} />
            </div>
            {needsColor ? (
              <div className="max-w-full rounded-[28px] bg-white p-4"><ColorSizePicker item={item} choice={picked ?? undefined} onSelect={pick} /></div>
            ) : (isSized || item.options.length > 1) && (
              <div role="group" aria-label={item.option} className="flex max-w-full flex-wrap justify-center gap-1.5 rounded-[32px] bg-white p-1.5">
                {item.options.map(({ optionId, name, stock }) => (
                  <button key={optionId} type="button" disabled={stock <= 0} aria-pressed={optionId === option?.optionId}
                    title={stock <= 0 ? "품절" : undefined} onClick={() => pick(optionId)}
                    className="min-h-12 max-w-full min-w-12 rounded-full bg-surface-muted px-3 text-[15px] font-bold wrap-anywhere enabled:hover:bg-brand-soft disabled:line-through disabled:opacity-50 aria-pressed:bg-brand aria-pressed:text-white aria-pressed:hover:bg-brand">
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="max-md:order-2"><ClothesBuyCard item={item} option={option} needsColor={needsColor} /></div>
        </div>
      </div>
    </div>
  );
}
