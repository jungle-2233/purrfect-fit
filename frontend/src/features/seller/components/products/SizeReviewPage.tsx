"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, Note } from "@/components/Card";
import { fetchSizeReview } from "../../productsApi";
import type { SizeReview } from "../../productTypes";
import { plainButton } from "../place/fields";
import { SellerFrame } from "../SellerFrame";
import { PhotoViewer } from "./PhotoViewer";
import { SizeForm } from "./SizeForm";

export function SizeReviewPage({ productId }: { productId: string }) {
  const [review, setReview] = useState<SizeReview>();
  const [error, setError] = useState<string>();
  const [reloadKey, setReloadKey] = useState(0);
  const [loadCount, setLoadCount] = useState(0);
  const [isTyping, setIsTyping] = useState(false);
  const [isJustSaved, setIsJustSaved] = useState(false);

  useEffect(() => {
    let active = true;
    fetchSizeReview(productId)
      .then((next) => {
        if (!active) return;
        setReview(next);
        setLoadCount((prev) => prev + 1);
        setError(undefined);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error && reason.name === "ApiError" ? reason.message : "사이즈를 불러오지 못했어요.");
      });
    return () => {
      active = false;
    };
  }, [productId, reloadKey]);

  const reload = () => setReloadKey((prev) => prev + 1);
  const isWaiting = review?.status === "reading" && !isTyping;
  return (
    <SellerFrame title="사이즈 확인" subtitle={review?.name} activeHref="/seller/products">
      {error && (
        <Card title="불러오지 못했어요">
          <p role="alert" className="mb-3 text-sm text-(--sub)">{error}</p>
          <button type="button" onClick={reload} className={`${plainButton} justify-self-start`}>다시 시도</button>
        </Card>
      )}
      {!review && !error && <p role="status" className="text-sm text-(--sub)">불러오는 중이에요</p>}
      {review && !error && (
        <>
          <div role="status"><Note strong>{messageOf(review, isTyping, isJustSaved)}</Note></div>
          {isWaiting ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setIsTyping(true)} className={plainButton}>직접 적기</button>
              <button type="button" onClick={reload} className={plainButton}>다 읽었는지 보기</button>
              <Link href="/seller/products" className={plainButton}>상품 목록으로</Link>
            </div>
          ) : (
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <PhotoViewer photos={review.photos} />
              {/* 새 값을 받은 뒤에 새로 시작한다. 받기 전에 바꾸면 옛값이 남는다 */}
              <SizeForm key={loadCount} review={review} onSaved={() => { setIsJustSaved(true); reload(); }} />
            </div>
          )}
        </>
      )}
    </SellerFrame>
  );
}

function messageOf({ status, reason }: SizeReview, isTyping: boolean, isJustSaved: boolean): string {
  if (status === "saved") return `${isJustSaved ? "사이즈를 저장했어요. " : ""}고치고 싶으면 값을 바꿔 다시 저장해 주세요. 이미 만든 3D 옷은 바뀌지 않아요.`;
  if (status === "needs_check") return `${reason}\n사진과 견줘 보고, 맞으면 저장해 주세요.`;
  if (status === "by_hand") return `${reason} 직접 적어 주세요.`;
  return isTyping ? "사진을 보고 직접 적어 주세요." : "AI가 상품 사진의 사이즈표를 차례대로 읽고 있어요. 기다리지 않고 직접 적어도 돼요.";
}
