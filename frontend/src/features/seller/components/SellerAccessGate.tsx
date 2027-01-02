"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { useMockSession } from "@/entities/session/useMockSession";
import { HasStoreContext } from "../hasStoreContext";
import { useSellerLogout } from "../hooks/useSellerLogout";
import { fetchSellerAccess, type SellerAccessState } from "../api";
import { fetchVetConsults } from "../consultsApi";
import type { VetConsults } from "../consultTypes";
import { fetchMyPlace } from "../placeApi";
import type { SellerPlace } from "../placeTypes";
import { ConsultProvider } from "./consults/ConsultContext";
import { PlaceProvider } from "./place/PlaceContext";
import { plainButton, primaryButton } from "./place/fields";
import { PlaceRegisterCard } from "./place/PlaceRegisterCard";
import { ReservationProvider } from "./reservations/ReservationContext";
import { AccessGateSkeletonCard } from "./SellerSkeletons";

/** hasAccount면 가게가 없어도 회원 정보와 로그아웃을 쓸 수 있다. */
function AccessShell({ hasAccount = false, children }: { hasAccount?: boolean; children: ReactNode }) {
  const logout = useSellerLogout();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-(--surface-border) bg-white px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <Logo />
          <span className="shrink-0 rounded-md bg-(--brand) px-2 py-0.5 text-[11px] font-bold text-white">
            판매자센터
          </span>
        </div>
        <Link
          href="/"
          className="shrink-0 rounded-lg border border-(--surface-border) bg-white px-3 py-1.5 text-xs font-bold text-(--foreground-muted) transition hover:border-(--brand) hover:text-(--brand)"
        >
          메인으로 가기 ↗
        </Link>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-12">
        {children}
        {hasAccount && (
          <div className="flex gap-5 text-sm font-bold text-(--sub)">
            <Link href="/seller/settings" className="flex min-h-11 items-center hover:underline">회원 정보</Link>
            <button type="button" onClick={logout} className="min-h-11 cursor-pointer hover:underline">로그아웃</button>
          </div>
        )}
      </main>
    </div>
  );
}

export function SellerAccessGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout } = useMockSession();
  const [state, setState] = useState<SellerAccessState | "loading">("loading");
  const [place, setPlace] = useState<SellerPlace | null>();
  const [consults, setConsults] = useState<VetConsults | null>();
  const [storeName, setStoreName] = useState<string>();
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let active = true;
    fetchSellerAccess().then(async ({ state: next, storeName: name }) => {
      // 가게를 불러오지 못해도 상품 판매자는 하던 일을 할 수 있어야 한다
      const mine = next === "authorized" ? await fetchMyPlace().catch(() => undefined) : null;
      // 가게 목록에는 병원이 없어서, 가게가 없으면 병원인지 확인한다
      const vet = next === "authorized" && !mine ? await fetchVetConsults().catch(() => undefined) : null;
      if (!active) return;
      setPlace(mine);
      setConsults(vet);
      setStoreName(name);
      setState(next);
    });
    return () => {
      active = false;
    };
  }, [retryKey]);

  const isWithoutStore = state === "noStore" || state === "hospitalWaiting";
  if (state === "authorized" || (isWithoutStore && pathname === "/seller/settings")) {
    return (
      <HasStoreContext value={!isWithoutStore}>
        <PlaceProvider initialPlace={place}>
          <ReservationProvider>
            <ConsultProvider initialConsults={consults} hospitalName={storeName}>{children}</ConsultProvider>
          </ReservationProvider>
        </PlaceProvider>
      </HasStoreContext>
    );
  }

  if (state === "loading") {
    return (
      <AccessShell>
        <AccessGateSkeletonCard />
      </AccessShell>
    );
  }

  if (state === "unauthenticated") {
    // 알림에서 온 상담 번호가 물음표 뒤에 있어 함께 넘긴다
    const loginHref = `/login?next=${encodeURIComponent(pathname + window.location.search)}`;
    return (
      <AccessShell>
        <section className="grid w-full max-w-md justify-items-center gap-4 rounded-2xl border border-(--line) bg-white p-8 text-center">
          <h1 className="text-xl font-extrabold text-foreground">
            판매자센터는 로그인 후 이용할 수 있어요
          </h1>
          <p className="text-sm leading-6 text-(--sub)">
            로그인하면 병원·미용실·호텔·쇼핑몰을 등록하고 관리할 수 있어요.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Link
              href={loginHref}
              className="inline-flex h-10 items-center rounded-xl bg-(--brand) px-5 text-sm font-bold text-white transition hover:bg-brand-hover"
            >
              로그인하기
            </Link>
            <Link href="/signup?type=seller" className={plainButton}>판매자 회원가입</Link>
            <Link href="/" className={plainButton}>메인으로 가기</Link>
          </div>
        </section>
      </AccessShell>
    );
  }

  if (state === "hospitalWaiting") {
    return (
      <AccessShell hasAccount>
        <section className="grid w-full max-w-md justify-items-center gap-4 rounded-2xl border border-(--line) bg-white p-8 text-center">
          <h1 className="text-xl font-extrabold text-foreground">면허를 확인하고 있어요</h1>
          <p className="text-sm leading-6 text-(--sub)">
            {storeName} 등록을 마쳤어요. 팀이 면허를 확인하면 보호자의 건강 상담에 답할 수 있어요.
          </p>
          <Link href="/" className={plainButton}>메인으로 가기</Link>
        </section>
      </AccessShell>
    );
  }

  if (state === "buyer") {
    return (
      <AccessShell>
        <section className="grid w-full max-w-md justify-items-center gap-4 rounded-2xl border border-(--line) bg-white p-8 text-center">
          <h1 className="text-xl font-extrabold text-foreground">소비자 계정으로 로그인했어요</h1>
          <p className="text-sm leading-6 text-(--sub)">
            가게는 판매자 계정으로만 만들 수 있어요. 판매자로 가입할 때는 다른 이메일을 써 주세요.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                logout();
                router.push("/signup?type=seller");
              }}
              className={primaryButton}
            >
              로그아웃하고 판매자로 가입하기
            </button>
            <Link href="/" className={plainButton}>메인으로 가기</Link>
          </div>
        </section>
      </AccessShell>
    );
  }

  if (state === "noStore") {
    return (
      <AccessShell hasAccount>
        <PlaceRegisterCard
          onCreated={() => {
            setState("loading");
            setRetryKey((prev) => prev + 1);
          }}
        />
      </AccessShell>
    );
  }

  return (
    <AccessShell>
      <section role="alert" className="grid w-full max-w-md justify-items-center gap-4 rounded-2xl border border-(--line) bg-white p-8 text-center">
        <h1 className="text-lg font-extrabold text-(--danger)">권한을 확인하지 못했어요</h1>
        <p className="text-sm text-(--sub)">
          서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
        <button
          type="button"
          onClick={() => {
            setState("loading");
            setRetryKey((prev) => prev + 1);
          }}
          className="cursor-pointer rounded-xl bg-(--brand) px-5 py-2.5 text-sm font-bold text-white transition hover:bg-brand-hover"
        >
          다시 시도
        </button>
      </section>
    </AccessShell>
  );
}
