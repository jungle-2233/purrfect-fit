"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, Note } from "@/components/Card";
import { fetchSellerDashboard } from "../../api";
import { fetchCorrections, type FitCorrectionList } from "../../correctionsApi";
import { isClothes } from "../../productForm";
import { sizeCheckPath } from "../../productList";
import type { SellerDashboardData } from "../../types";
import { plainButton } from "../place/fields";
import { SellerFrame } from "../SellerFrame";
import { CorrectionCard } from "./CorrectionCard";
import { ResolvedCard } from "./ResolvedCard";

/** 치수 보정 제안과 사이즈 확인을 모은다. productId가 있으면 그 상품 것만 보여 준다. */
export function CorrectionsPage({ productId }: { productId?: string }) {
  const [data, setData] = useState<{ list: FitCorrectionList; home: SellerDashboardData }>();
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([fetchCorrections(), fetchSellerDashboard()])
      .then(([list, home]) => {
        if (!active) return;
        setData({ list, home });
        setError(undefined);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error && reason.name === "ApiError" ? reason.message : "수정 제안을 불러오지 못했어요.");
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const reload = () => setReloadKey((prev) => prev + 1);
  const isShown = (item: { productId: string }) => !productId || item.productId === productId;
  const corrections = data?.list.corrections.filter(isShown) ?? [];
  const toCheck = data?.home.products.filter((product) => isShown(product) && product.sizeStatus === "needs_check") ?? [];

  return (
    <SellerFrame title="수정 제안" subtitle="치수는 확인하고 눌러야 바뀌어요." storeName={data?.home.store.storeName} badges={data?.home.badges} activeHref="/seller/corrections">
      {error && (
        <Card title="불러오지 못했어요">
          <p role="alert" className="mb-3 text-sm text-(--sub)">{error}</p>
          <button type="button" onClick={reload} className={`${plainButton} justify-self-start`}>다시 시도</button>
        </Card>
      )}
      {!data && !error && <p role="status" className="text-sm text-(--sub)">불러오는 중이에요</p>}
      {data && !error && (
        <>
          <div role="status" className="empty:hidden">{message && <Note strong>{message}</Note>}</div>
          {productId && <Link href="/seller/corrections" className={`${plainButton} justify-self-start`}>모든 상품 보기</Link>}
          <Card title={`치수 보정 제안 (${corrections.length})`}>
            {corrections.length > 0 ? (
              <ul className="divide-y divide-(--line)">
                {corrections.map((correction) => (
                  // 지금 치수가 바뀌면 옛값을 보내지 않게 새로 시작한다
                  <CorrectionCard key={`${correction.correctionId} ${Object.values(correction.row)}`} correction={correction} onDecided={(text) => { setMessage(text); reload(); }} />
                ))}
              </ul>
            ) : (
              <NoCorrection productId={productId} list={data.list} home={data.home} />
            )}
          </Card>
          {toCheck.length > 0 && (
            <Card title={`사이즈 확인 (${toCheck.length})`}>
              <ul className="divide-y divide-(--line)">
                {toCheck.map((product) => (
                  <li key={product.productId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold break-words">{product.name}</p>
                      <p className="mt-1 text-xs text-(--sub)">AI가 읽은 사이즈표를 확인해 주세요.</p>
                    </div>
                    <Link href={sizeCheckPath(product.productId)} className={plainButton}>사이즈 확인하기</Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <ResolvedCard items={data.list.resolved.filter(isShown)} />
        </>
      )}
    </SellerFrame>
  );
}

function NoCorrection({ productId, list, home }: { productId?: string; list: FitCorrectionList; home: SellerDashboardData }) {
  if (!productId) return <p className="text-sm text-(--sub)">지금은 제안이 없어요. 같은 사이즈가 작거나 컸다는 강아지가 3마리 모이면 알려 드려요.</p>;
  const product = home.products.find((item) => item.productId === productId);
  if (!product) return <p className="text-sm text-(--sub)">이 상품을 찾을 수 없어요.</p>;
  const issue = list.issues.find((item) => item.productId === productId);
  const counts = issue && [issue.small && `"작았어요" ${issue.small}건`, issue.large && `"컸어요" ${issue.large}건`].filter(Boolean).join(", ");
  return (
    <div className="grid justify-items-start gap-3">
      <div>
        <p className="text-sm font-bold break-words">{product.name}에는 지금 보정 제안이 없어요</p>
        <p className="mt-1 text-xs leading-5 text-(--sub)">
          {counts && `후기에 ${counts}이 있어요. `}같은 사이즈가 작거나 컸다는 강아지가 3마리 모이면 제안해 드려요.
        </p>
      </div>
      {isClothes(product.category) && <Link href={sizeCheckPath(productId)} className={plainButton}>사이즈 고치기</Link>}
    </div>
  );
}
