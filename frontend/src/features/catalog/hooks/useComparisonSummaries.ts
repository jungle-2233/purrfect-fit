import { useEffect, useState } from "react";
import { fetchReviewSummary } from "@/entities/review/api";
import type { MemberDog } from "../types";
import type { ComparisonProduct, Summaries } from "../alternatives";

export function useComparisonSummaries(dog: MemberDog | null, items: ComparisonProduct[]): Summaries {
  const petId = dog?.petId;
  const ids = items.map(item => item.productId).join(",");
  const key = JSON.stringify([petId, dog?.weightKg, dog?.chestCm, ids]);
  const [loaded, setLoaded] = useState<{ key: string; data: Summaries }>();
  useEffect(() => {
    if (!petId) return;
    let ignore = false;
    Promise.all(ids.split(",").map(async id => {
      const counts = await fetchReviewSummary(id, petId).then(summary => summary.counts).catch(() => null);
      return [id, counts] as const;
    })).then(entries => {
      if (!ignore) setLoaded({ key, data: Object.fromEntries(entries) });
    });
    return () => { ignore = true; };
  }, [key, ids, petId]);
  return loaded?.key === key ? loaded.data : {};
}
