import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import { HOME_QUICK_CATEGORIES } from "../homeData";

export function HomeQuickCategories() {
  return (
    <section aria-label="빠른 카테고리" className="bg-white">
      <div className="mx-auto grid max-w-[1280px] auto-cols-[minmax(82px,1fr)] grid-flow-col gap-3 overflow-x-auto px-5 py-7 lg:grid-cols-8 lg:px-8">
        {HOME_QUICK_CATEGORIES.map((item) => (
          <Link
            key={item.label}
            href={item.href}
            className="group flex flex-col items-center gap-2"
          >
            <span
              className={`flex size-[62px] items-center justify-center overflow-hidden rounded-[20px] transition group-hover:-translate-y-0.5 ${
                item.highlight
                  ? "bg-personalized ring-1 ring-[#efe4da]"
                  : "bg-[#f7f6f5]"
              } ${item.imageFit === "contain" ? "p-1.5" : ""}`}
            >
              {item.imageSrc ? (
                <AssetImage
                  src={item.imageSrc}
                  alt=""
                  className={`size-full ${
                    item.imageFit === "contain" ? "object-contain" : "object-cover"
                  }`}
                />
              ) : (
                <svg
                  width="26"
                  height="26"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#4a2f27"
                  strokeWidth="1.8"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="8" r="4" />
                  <path d="M5 20c0-3.8 3.1-6 7-6s7 2.2 7 6" />
                </svg>
              )}
            </span>
            <span
              className={`whitespace-nowrap text-[12px] ${
                item.highlight ? "font-bold text-brand" : "font-semibold text-[#332a26]"
              }`}
            >
              {item.label}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
