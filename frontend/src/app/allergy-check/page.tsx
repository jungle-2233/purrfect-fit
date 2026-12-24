import { notFound } from "next/navigation";
import { fetchSnack, fetchSnacks } from "@/features/allergy-check/api";
import { AllergyCheck } from "@/features/allergy-check/components/AllergyCheck";
import { SnackPicker } from "@/features/allergy-check/components/SnackPicker";

// 상품 상세에 넣기로 정하면 AllergyCheck를 그쪽으로 옮기고 이 주소는 지운다.
export default async function AllergyCheckPage({ searchParams }: PageProps<"/allergy-check">) {
  const { snack: id = "salmon" } = await searchParams;
  const snack = typeof id === "string" ? await fetchSnack(id) : null;
  if (!snack) notFound();

  return (
    <>
      <SnackPicker snacks={await fetchSnacks()} currentId={snack.id} />
      <AllergyCheck snack={snack} />
    </>
  );
}
