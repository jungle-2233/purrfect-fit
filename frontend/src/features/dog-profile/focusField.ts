/** 접힌 카드 안에 있는 칸이면 카드를 펼치고 그 칸으로 간다. */
export function focusField(id: string) {
  const field = document.getElementById(id) ?? document.getElementsByName(id)[0];
  field?.closest("details")?.setAttribute("open", "");
  field?.focus();
}
