export function InfoTabs({ tabs }: { tabs: string[][] }) {
  return (
    <nav aria-label="상품 정보" className="my-7 flex gap-6 overflow-x-auto border-y border-surface-border text-sm font-bold md:gap-12">
      {tabs.map(([id,title]) => (
        <a className="shrink-0 border-b-2 border-transparent py-5 hover:border-safe focus:border-safe" key={id} href={`#${id}`}>{title}</a>
      ))}
    </nav>
  );
}

export function FeatureCards({ features }: { features: string[][] }) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {features.map(([title,desc],i) => (
        <div key={title} className="rounded-xl bg-[#f5f8f5] p-6">
          <b className="text-sm text-safe">0{i+1}</b><h3 className="my-2 font-bold">{title}</h3>
          <p className="text-sm">{desc}</p>
        </div>
      ))}
    </div>
  );
}

export function ShippingInfo() {
  return (
    <section id="shipping" className="scroll-mt-32 border-t border-surface-border py-8 leading-8">
      <h2 className="mb-4 text-xl font-bold">배송 · 교환 · 반품 안내</h2>
      <p>배송비 3,000원 (50,000원 이상 무료) · 평일 오후 2시 이전 주문 시 당일 출고</p>
      <p>수령 후 7일 이내 접수 · 단순 변심 반품 배송비 3,000원 (교환 왕복 6,000원)</p>
    </section>
  );
}
