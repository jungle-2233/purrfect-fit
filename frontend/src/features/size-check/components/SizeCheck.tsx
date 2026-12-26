"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Card } from "@/components/Card";
import { LoginCard } from "@/components/LoginCard";
import { judge, PARTS } from "../fit";
import { useDogMeasures } from "../hooks/useDogMeasures";
import type { Measures, Product } from "../types";
import { SizeSummary } from "./SizeSummary";
import { VerdictCard } from "./VerdictCard";

const NO_MEASURES: Measures = { neckCm: null, chestCm: null, backCm: null };

export function SizeCheck({ product }: { product: Product }) {
  const dog = useDogMeasures();
  const [pickedName, setPickedName] = useState<string | null>(null);

  if (dog.status === "loading") return <p role="status">사이즈를 확인하는 중이에요.</p>;
  if (dog.status === "loadFailed") {
    return <p role="alert">강아지 치수를 불러오지 못했어요. 새로고침해 주세요.</p>;
  }

  const measures = dog.profile ?? NO_MEASURES;
  const verdict = judge(product.sizes, measures);
  const recommendedName = verdict.status === "fit" ? verdict.size.name : null;
  const selectedName = pickedName ?? recommendedName;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section aria-labelledby="product-name" className="grid items-start gap-8 rounded-[20px] bg-white p-5 md:col-span-2 md:grid-cols-2 md:p-6">
        <div className="relative h-[280px] overflow-hidden rounded-2xl bg-(--notice) md:h-[440px]">
          <Image src={product.imageUrl} alt={product.name} fill priority sizes="(min-width:768px) 560px, 100vw" className="object-cover" />
        </div>
        <div className="@container min-w-0">
          <p className="text-[13px] font-bold text-(--sub)">의류·하네스 · {product.brand}</p>
          <h1 id="product-name" className="mt-1 text-[28px] leading-10 font-bold">{product.name}</h1>
          <p className="mt-1 border-b border-(--line) pb-4 text-2xl font-bold">{product.price.toLocaleString("ko-KR")}원</p>
          <fieldset className="my-4 flex flex-wrap items-center gap-2">
            <legend className="float-left mr-6 text-[13px] font-bold">사이즈</legend>
            {product.sizes.map(({ name }) => (
              <label
                key={name}
                className="flex h-8 cursor-pointer items-center rounded-full border border-(--line) px-4 text-[13px] font-bold has-checked:border-(--brand) has-checked:bg-(--brand) has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--brand)"
              >
                <input type="radio" name="size" className="sr-only" checked={selectedName === name} onChange={() => setPickedName(name)} />
                {name === recommendedName ? `${name} · 추천` : name}
              </label>
            ))}
          </fieldset>
          {dog.profile ? (
            <VerdictCard verdict={verdict} measures={dog.profile} dog={dog} />
          ) : dog.needsLogin ? (
            <LoginCard next="/size-check">로그인하면 우리 아이에게 맞는 사이즈를 알려 드려요.</LoginCard>
          ) : (
            <Card title="우리 아이에게 맞는지 보려면">
              <p className="mb-3 text-[13px]">강아지 프로필을 먼저 등록해 주세요. 치수는 비워 둬도 돼요.</p>
              <Link href="/dog-profile" className="self-start rounded-[10px] bg-(--brand) px-4 py-2 text-sm font-bold text-white">
                프로필 등록하기
              </Link>
            </Card>
          )}
          <p className="mt-4 text-[13px] text-(--sub)">{selectedName ? `선택한 사이즈 · ${selectedName}` : "사이즈를 골라 주세요"}</p>
        </div>
      </section>
      <SizeSummary sizes={product.sizes} dog={measures} verdict={verdict} selected={product.sizes.find(({ name }) => name === selectedName)} />
      <Card title="옷 치수">
        <ul className="text-[13px] leading-[21px] text-(--sub)">
          {product.sizes.map((size) => (
            <li key={size.name}>
              {size.name} · {PARTS.map(({ key, label }) => `${label} ${size[key] === null ? "미기재" : `${size[key]}cm`}`).join(" / ")}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
