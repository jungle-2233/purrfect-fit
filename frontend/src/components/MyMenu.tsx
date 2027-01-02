"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMockSession } from "@/entities/session/useMockSession";
import { PetRow, PetTrigger } from "./HeaderPet";
import { UserIcon } from "./icons";

const icon = <UserIcon className="size-[22px] text-brand" />;

const items = [
  { label: "마이페이지 홈", href: "/my-page" },
  { label: "주문 · 배송", href: "/my-page/orders" },
  { label: "찜한 상품", href: "/my-page/wishlist" },
];

/** 판매자에게는 마이페이지 대신 판매자센터로 가는 길을 보여 준다. */
const sellerItems = [
  { label: "판매자센터", href: "/seller" },
  { label: "회원 정보", href: "/seller/settings" },
];

const row = "block w-full rounded-lg px-3 py-2.5 text-left hover:bg-surface-muted";
const textTrigger = "flex min-h-11 shrink-0 items-center rounded-full px-3 hover:bg-white/60 md:px-4";
const SCREEN_GAP = 12;

/** 아이콘 가운데에 맞춘 상자가 화면 오른쪽으로 넘치면 넘친 만큼 왼쪽으로 옮긴다. */
function keepOnScreen(box: HTMLDivElement | null) {
  if (!box) return;
  const over = box.getBoundingClientRect().right + SCREEN_GAP - document.documentElement.clientWidth;
  if (over > 0) box.style.marginLeft = `${-over}px`;
}

/** isText면 아이콘 대신 아이 얼굴과 이름을 보여 주고, 목록 맨 위에 아이 프로필을 넣는다. 로그인 전에는 로그인 링크, 로그인하면 마이페이지 아이콘과 바로가기 목록을 보여준다. */
export function MyMenu({ isText = false }) {
  const { session, logout } = useMockSession();
  const pathname = usePathname();
  const router = useRouter();

  const loginHref =
    pathname && pathname !== "/" && pathname !== "/login" && pathname !== "/signup"
      ? `/login?next=${encodeURIComponent(pathname)}`
      : "/login";

  if (!session) {
    return (
      <Link href={loginHref} className={isText ? textTrigger : "flex shrink-0 items-center gap-1.5 hover:opacity-80"}>
        {!isText && icon}로그인
      </Link>
    );
  }
  const isSeller = session.accountType === "seller";
  const Menu = isText && !isSeller ? PetShortcutMenu : ShortcutMenu;
  return (
    <Menu
      isMyPage={pathname === "/my-page"}
      isSeller={isSeller}
      onLogout={() => {
        logout();
        router.push("/");
      }}
    />
  );
}

interface ShortcutMenuProps {
  isMyPage: boolean;
  isSeller: boolean;
  onLogout: () => void;
  /** 있으면 아이 프로필을 함께 보여 준다 */
  profile?: ReturnType<typeof useDogProfile>;
}

function PetShortcutMenu(props: ShortcutMenuProps) {
  return <ShortcutMenu {...props} profile={useDogProfile()} />;
}

/**
 * 마우스를 올리거나 Tab으로 들어오면 열린다. 목록은 모든 화면에서 같다. 아이콘은 마이페이지로 가는 링크다.
 * 마이페이지에서는 아이콘이 목록을 여는 버튼이 된다. 터치 화면에서도 로그아웃할 수 있어야 해서다.
 */
function ShortcutMenu({ isMyPage, isSeller, onLogout, profile }: ShortcutMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const close = () => setIsOpen(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // 목록 안에 있던 초점이 사라지지 않게 아이콘으로 돌려준다
      if (menu.current?.contains(document.activeElement)) menu.current.querySelector<HTMLElement>("a, button")?.focus();
      setIsOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [isOpen]);

  const dog = profile?.status === "ready" ? profile.dog : null;
  const content = profile ? <PetTrigger dog={dog} /> : icon;
  const trigger = {
    "aria-label": isSeller ? "판매자센터" : dog ? `${dog.name}, 마이페이지` : "마이페이지",
    "aria-expanded": isOpen,
    className: profile ? `${textTrigger} max-md:min-w-11 max-md:justify-center max-md:px-1.5 cursor-pointer` : `-m-2 block cursor-pointer rounded-full p-2 ${isOpen ? "bg-surface-muted" : ""}`,
  };

  return (
    <div
      ref={menu}
      className="relative"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setIsOpen(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") close();
      }}
      onFocus={(event) => {
        if (event.target.matches(":focus-visible")) setIsOpen(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      {isMyPage ? (
        <button
          type="button"
          {...trigger}
          onClick={(event) => {
            // 마우스와 키보드는 이미 열린 채로 누르므로 닫지 않는다. 터치만 누를 때마다 열고 닫는다.
            const isTouch = (event.nativeEvent as PointerEvent).pointerType === "touch";
            setIsOpen(!(isTouch && isOpen));
          }}
        >
          {content}
        </button>
      ) : (
        <Link
          href={isSeller ? "/seller" : "/my-page"}
          {...trigger}
          onClick={(event) => {
            // 마우스를 올릴 수 없는 터치에서는 바로 가지 않고 아이 프로필이나 판매자용 바로가기가 있는 목록을 먼저 보여 준다
            if ((!profile && !isSeller) || (event.nativeEvent as PointerEvent).pointerType !== "touch") return;
            event.preventDefault();
            setIsOpen(!isOpen);
          }}
        >
          {content}
        </Link>
      )}
      {isOpen && (
        // 위쪽 여백도 메뉴에 속해서 아이콘에서 상자로 내려가는 동안 닫히지 않는다
        <div ref={keepOnScreen} className="absolute top-full left-1/2 z-40 -translate-x-1/2 pt-4">
          <div className={`shadow-pawfit ${profile ? "w-64" : "w-44"} rounded-2xl border border-surface-border bg-white p-2 text-[15px] font-medium text-foreground`}>
            {profile && <PetRow profile={profile} onPick={close} />}
            <ul>
              {(isSeller ? sellerItems : items).map(({ label, href }) => (
                <li key={href}>
                  <Link href={href} onClick={close} className={row}>{label}</Link>
                </li>
              ))}
            </ul>
            <div className="mt-2 border-t border-surface-border pt-2">
              <button type="button" onClick={onLogout} className={`${row} cursor-pointer`}>로그아웃</button>
            </div>
          </div>
        </div>
      )}
      {isOpen && (
        <span aria-hidden className="absolute top-[calc(100%+11px)] left-1/2 z-40 size-3 -translate-x-1/2 rotate-45 border-t border-l border-surface-border bg-white" />
      )}
    </div>
  );
}
