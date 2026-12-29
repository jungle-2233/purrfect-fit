/** 무료배송까지 얼마나 찼는지 보여 주는 막대. 다 채우면 할 일이 없으므로 쓰는 화면에서 감춘다. */
export function ShippingBar({ percent, height = "h-2" }: { percent: number; height?: string }) {
  return (
    <div aria-hidden className={`${height} overflow-hidden rounded-full bg-brand/10`}>
      <div className="h-full rounded-full bg-brand transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${percent}%` }} />
    </div>
  );
}
