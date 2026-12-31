import { ConsultDetail } from "@/features/community/components/ConsultDetail";

export default async function ConsultPage({ params }: PageProps<"/community/consults/[consultId]">) {
  const { consultId } = await params;
  return <ConsultDetail consultId={consultId} />;
}
