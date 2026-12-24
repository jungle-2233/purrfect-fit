import type { useDogProfile } from "../hooks/useDogProfile";

export function SaveMessage({ status }: { status: ReturnType<typeof useDogProfile>["status"] }) {
  return (
    <p role="status" className="mt-2 text-center text-[13px]">
      {status === "saved" && "저장했어요."}
      {status === "saveFailed" && "저장하지 못했어요. 사진이 크면 더 작은 사진으로 바꿔 주세요."}
    </p>
  );
}
