import Image from "next/image";

const features = [
  ["하네스 위에 입혀요", "등 가운데 연결부가 있어 하네스를 벗기지 않아도 돼요."],
  ["앞지퍼로 바로 입혀요", "머리를 끼우지 않고 앞으로 감싸서 잠가요."],
];

/** 하네스 겸용 패딩 조끼의 상품 설명 */
export function VestStory() {
  return (
    <>
      <section className="space-y-7">
        <div className="relative h-[300px] overflow-hidden rounded-[28px] md:h-[520px] md:rounded-[36px]">
          <Image fill sizes="(min-width:1040px) 1000px, 100vw" src="/catalog/snow.png" alt="눈길을 걷는 패딩 조끼 입은 강아지" className="object-cover object-[70%_45%]" />
        </div>
        <div className="grid gap-3 md:grid-cols-2 md:gap-12">
          <h2 className="text-[28px] leading-[1.3] font-extrabold tracking-[-0.03em] md:text-[34px]">눈길 산책도 가볍고 따뜻하게</h2>
          <p className="text-[15px] leading-[1.65] text-foreground-muted">가벼운 솜을 채워 누빈 조끼예요. 소매가 없어 걷기 편해요.</p>
        </div>
      </section>
      <section className="grid items-center gap-8 md:grid-cols-[3fr_2fr] md:gap-12">
        <div className="relative aspect-[16/10] overflow-hidden rounded-[28px] md:rounded-[36px]">
          <Image fill sizes="(min-width:768px) 580px, 100vw" src="/catalog/side.png" alt="등 가운데 하네스 고리가 있는 옆모습" className="object-cover" />
        </div>
        <div className="space-y-7">
          {features.map(([title, text]) => (
            <div key={title}>
              <h3 className="text-[24px] leading-[1.3] font-extrabold tracking-[-0.03em]">{title}</h3>
              <p className="mt-2 text-[15px] leading-[1.65] text-foreground-muted">{text}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
