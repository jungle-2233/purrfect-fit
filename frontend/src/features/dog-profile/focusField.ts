/** id나 name이 같은 칸으로 간다. */
export function focusField(id: string) {
  const field = document.getElementById(id) ?? document.getElementsByName(id)[0];
  field?.focus();
}
