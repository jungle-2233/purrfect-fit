"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Card } from "@/components/Card";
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
    <div className="grid items-start gap-6 rounded-[20px] bg-white p-5 md:p-8 lg:grid-cols-[420px_1fr]">
      <div>
        <div className="relative h-[280px] overflow-hidden rounded-2xl bg-(--notice)">
          <Image src={product.imageUrl} alt={product.name} fill sizes="420px" className="object-cover" />
        </div>
        <h1 className="mt-4 text-lg font-bold">{product.name}</h1>
        <p className="text-2xl font-bold">{product.price.toLocaleString("ko-KR")}원</p>
        <fieldset className="mt-4 mb-5 flex flex-wrap items-center gap-2">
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

      <div className="grid gap-3">
        {dog.profile ? (
          <VerdictCard verdict={verdict} measures={dog.profile} dog={dog} />
        ) : (
          <Card title="우리 아이에게 맞는지 보려면">
            <p className="mb-3 text-[13px]">강아지 프로필을 먼저 등록해 주세요. 치수는 비워 둬도 돼요.</p>
            <Link href="/dog-profile" className="self-start rounded-[10px] bg-(--brand) px-4 py-2 text-sm font-bold text-white">
              프로필 등록하기
            </Link>
          </Card>
        )}
        <SizeSummary sizes={product.sizes} dog={measures} verdict={verdict} selected={product.sizes.find(({ name }) => name === selectedName)} />
      </div>
    </div>
  );
}
