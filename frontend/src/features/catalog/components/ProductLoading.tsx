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

export function ProductDetailLoading() {
  return (
    <LoadingFrame label="상품 상세 정보를 불러오고 있어요.">
      <div className="mx-auto max-w-[1440px] px-5 pb-20 xl:px-[120px]">
        <Skeleton className="my-5 h-14 rounded-xl" />
        <Skeleton className="mb-3 h-4 w-44" />
        <div className="grid items-start gap-8 md:grid-cols-2">
          <Skeleton className="aspect-[586/459] rounded-2xl" />
          <div>
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="mt-3 h-9 w-5/6" />
            <Skeleton className="mt-5 h-8 w-1/4" />
            <Skeleton className="mt-8 h-24 rounded-xl" />
            <Skeleton className="mt-6 h-12" />
            <Skeleton className="mt-4 h-14 rounded-xl" />
          </div>
        </div>
      </div>
    </LoadingFrame>
  );
}
