"use client";

import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { useMockSession } from "@/entities/session/useMockSession";

/** 마이페이지는 소비자용이라, 판매자 계정은 판매자센터의 같은 자리로 보낸다. */
export function SellerRedirect({ to, children }: { to: string; children: ReactNode }) {
  const { session } = useMockSession();
  if (session?.accountType === "seller") redirect(to);
  return children;
}
