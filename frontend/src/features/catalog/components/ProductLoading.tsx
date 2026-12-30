import { ShopHeader } from "@/components/ShopHeader";
import { CategoryNav } from "./CategoryNav";
import styles from "./loading.module.css";

function Skeleton({ className }: { className: string }) {
  return <div className={`rounded-md bg-[#eeeae6] ${className}`} />;
}

function LoadingFrame({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <>
      <ShopHeader />
      <CategoryNav />
      <main className={styles.delayed} role="status">
        <span className="sr-only">{label}</span>
        <div aria-hidden="true" className="motion-safe:animate-pulse">{children}</div>
      </main>
    </>
  );
}

export function ProductListLoading() {
  return (
    <LoadingFrame label="상품 목록을 불러오고 있어요.">
      <div className="mx-auto max-w-[1280px] px-5 py-10 lg:px-8">
        <Skeleton className="mb-3 h-4 w-24" />
        <div>
          <Skeleton className="h-9 w-32" />
          <Skeleton className="mt-1 h-5 w-16" />
            <Skeleton className="ml-auto mt-4 h-5 w-48" />
        </div>
        <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-9 md:grid-cols-4 lg:gap-x-5">
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index}>
              <Skeleton className="aspect-square rounded-xl" />
              <Skeleton className="mt-3 h-3 w-1/3" />
              <Skeleton className="mt-2 h-4 w-5/6" />
              <Skeleton className="mt-2 h-5 w-2/5" />
            </div>
          ))}
        </div>
      </div>
    </LoadingFrame>
  );
}

/** 옷과 다른 상품의 상세는 헤더와 배치가 달라서, 어느 쪽에도 어긋나지 않게 안내 문구만 보여 준다. */
export function ProductDetailLoading() {
  return (
    <main role="status" className="grid min-h-dvh place-items-center">
      <p className={`text-[15px] text-foreground-muted ${styles.delayed}`}>상품 정보를 불러오고 있어요.</p>
    </main>
  );
}
