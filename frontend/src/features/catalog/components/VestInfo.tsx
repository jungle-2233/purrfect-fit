import Image from "next/image";

const features = [
  ["앞지퍼 간편 착용", "머리나 뒷다리를 끼우지 않고 앞으로 감싸 지퍼로 잠가요."],
  ["하네스 겸용 연결부", "등 중앙 연결부가 있어 하네스 위에 편하게 입힐 수 있어요."],
  ["가벼운 퀼팅 보온", "생활 발수 폴리에스터 겉감과 솜 충전재로 눈길에도 포근해요."],
];

const tabs = [
  ["detail", "상품 상세"], ["size", "사이즈·소재"], ["reviews", "맞춤 후기 480"],
  ["questions", "Q&A 24"], ["shipping", "배송·교환·반품"],
];

export function VestInfo() {
  return (
    <>
      <nav className="my-7 flex gap-6 overflow-x-auto border-y border-surface-border text-sm font-bold md:gap-12">
        {tabs.map(([id,title]) => (
          <a className="shrink-0 border-b-2 border-transparent py-5 hover:border-safe focus:border-safe" key={id} href={`#${id}`}>{title}</a>
        ))}
      </nav>
      <section id="detail" className="scroll-mt-32 space-y-5">
        <div className="grid overflow-hidden rounded-2xl bg-[#fbf5ef] md:grid-cols-[2fr_3fr]">
          <div className="self-center p-8 lg:p-12">
            <span className="rounded-full bg-safe-soft px-3 py-1 text-xs font-bold text-safe">겨울 산책 방한 아우터</span>
            <h2 className="my-6 text-3xl font-black leading-tight lg:text-4xl">영하의 눈길 산책도,<br />가볍고 따뜻하게.</h2>
            <p>뒷다리를 들지 않고 입힐 수 있는 앞지퍼 구조와 등 중앙 하네스 연결부를 갖춘 패딩 조끼입니다.</p>
          </div>
          <div className="relative aspect-[8/5] min-h-full">
            <Image fill sizes="720px" src="/catalog/snow.png" alt="눈길에서 패딩을 입은 강아지" className="object-cover" />
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {features.map(([title,desc],i) => (
            <div key={title} className="rounded-xl bg-[#f5f8f5] p-6">
              <b className="text-sm text-safe">0{i+1}</b><h3 className="my-2 font-bold">{title}</h3>
              <p className="text-sm">{desc}</p>
            </div>
          ))}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          {features.slice(0,2).map(([title,desc],i) => (
            <figure key={title} className="overflow-hidden rounded-xl border border-surface-border">
              <div className="relative aspect-[16/9] overflow-hidden bg-surface">
                <Image fill sizes="590px" alt={title} src={i ? "/catalog/side.png" : "/catalog/vest.png"}
                  className={i ? "object-cover" : "origin-top scale-x-[1.59] scale-y-[1.92] -translate-y-[31%]"} />
              </div>
              <figcaption className="p-5"><b>DETAIL 0{i+1} · {title}</b><p className="mt-2 text-sm">{desc}</p></figcaption>
            </figure>
          ))}
        </div>
      </section>
      <section id="size" className="my-10 scroll-mt-32">
        <h2 className="mb-5 text-2xl font-bold">사이즈 · 소재</h2>
        <div className="grid gap-6 md:grid-cols-[3fr_2fr]">
          <table className="text-center text-sm">
            <caption className="mb-3 text-left">전체 사이즈표 (단위 cm)</caption>
            <thead className="bg-safe-soft"><tr><th>사이즈</th><th>목둘레</th><th>가슴둘레</th><th>등길이</th></tr></thead>
            <tbody>
              {["S 22 35 26","M 26 41 31","L 29 46 35"].map(row => (
                <tr key={row} className="border-b border-surface-border even:bg-safe-soft even:font-bold">
                  {row.split(" ").map(value => <td key={value} className="py-2">{value}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="rounded-xl bg-[#f5f8f5] p-6 leading-8">
            <b>소재 · 세탁 관리 안내</b>
            <p>겉감 폴리에스터 100% · 충전재 경량 솜</p>
            <p>중성세제로 30°C 이하 찬물 손세탁 후 자연 건조해 주세요.</p>
          </div>
        </div>
      </section>
      <section id="reviews" className="scroll-mt-32 border-t border-surface-border py-8">
        <h2 className="text-xl font-bold">구매 후기 480</h2>
        <div className="my-5 flex flex-wrap gap-6 rounded-xl bg-[#f5f8f5] p-6">
          <strong>4.8 <span className="text-amber-600">★★★★★</span></strong>
          <p>콩이와 체형이 비슷한 12마리 중 9마리가 M이 맞았어요.</p>
        </div>
        <p className="text-sm text-foreground-muted">말티즈 · 4.0kg · 가슴 37cm · M 구매</p>
        <p className="mt-2">가슴이 끼지 않고 딱 좋아요. 한 치수 크게 안 사도 돼요.</p>
      </section>
      <section id="questions" className="scroll-mt-32 border-t border-surface-border py-8">
        <h2 className="mb-5 text-xl font-bold">상품 Q&A 24</h2>
        <details open>
          <summary className="cursor-pointer font-bold">H형 하네스 위에 입을 때 리드줄 고리가 잘 통과하나요?</summary>
          <p className="mt-3">같은 하네스를 쓰는 보호자 5명 중 4명이 편하게 착용했어요. 큰 D링은 빡빡할 수 있어요.</p>
        </details>
      </section>
      <section id="shipping" className="scroll-mt-32 border-t border-surface-border py-8 leading-8">
        <h2 className="mb-4 text-xl font-bold">배송 · 교환 · 반품 안내</h2>
        <p>배송비 3,000원 (50,000원 이상 무료) · 평일 오후 2시 이전 주문 시 당일 출고</p>
        <p>수령 후 7일 이내 접수 · 단순 변심 반품 배송비 3,000원 (교환 왕복 6,000원)</p>
      </section>
    </>
  );
}
