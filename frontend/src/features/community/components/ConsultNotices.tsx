/** 상담 화면에 늘 보여 주는 안내. 문구는 docs/store-platform-design.md "수의사에게 물어보기"를 따른다. */
export function EmergencyNotice() {
  return (
    <p className="rounded-2xl bg-warn-soft px-4 py-3.5 text-[15px] leading-[1.6] text-warn">
      답변까지 시간이 걸릴 수 있어요. 응급이면 24시간 동물병원에 연락하세요.
    </p>
  );
}
