import { useConfirm } from "@/components/useConfirm";
import type { useToast } from "@/components/useToast";
import { deletePost } from "../api";

/** 내 글을 지우기 전에 한 번 묻고, 지운 뒤 알린다. dialog는 화면에 넣어 둔다. */
export function useDeletePost(showToast: ReturnType<typeof useToast>["showToast"]) {
  const { confirm, dialog } = useConfirm();

  async function remove(postId: string, onDeleted: () => void) {
    if (!(await confirm("이 글을 삭제할까요?", "삭제하기", { detail: "사진과 글이 지워져요.", icon: "!", isDanger: true }))) return;
    try {
      await deletePost(postId);
    } catch (error) {
      console.error("글을 지우지 못했어요.", error);
      showToast("삭제하지 못했어요. 다시 눌러 주세요.", { tone: "failed" });
      return;
    }
    onDeleted();
    showToast("글을 삭제했어요.");
  }

  return { remove, dialog };
}
