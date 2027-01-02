import type { Consult, ConsultStatus } from "../types";

/** 답변이 왔는지, 끝났는지 알리는 표시 */
export function ConsultBadge({ status }: { status: ConsultStatus | null }) {
  const isAnswered = status === "answered";
  if (status === "done") return <p className="w-fit shrink-0 rounded-full bg-surface-muted px-2.5 py-1 text-[12px] font-bold text-brand">끝난 상담</p>;
  return <p className={`w-fit shrink-0 rounded-full px-2.5 py-1 text-[12px] font-bold ${isAnswered ? "bg-safe-soft text-safe" : "bg-warn-soft text-warn"}`}>{isAnswered ? "수의사 답변 도착" : "수의사 확인 중"}</p>;
}

export function cardDetail({ status, isOpenToAll, regularVetName }: Consult) {
  if (status === "answered") return "추가 질문을 1번 할 수 있어요.";
  if (status === "taken") return "수의사가 답변을 쓰고 있어요.";
  if (status === "asked") return "추가 질문을 보냈어요.";
  if (!isOpenToAll) return "단골 병원에 보냈어요.";
  return regularVetName ? "다른 수의사에게도 보냈어요." : "공용 목록에 올렸어요.";
}
