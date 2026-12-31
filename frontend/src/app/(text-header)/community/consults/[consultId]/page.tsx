import { ConsultRoom } from "@/features/community/components/ConsultRoom";

export default async function ConsultPage({ params }: PageProps<"/community/consults/[consultId]">) {
  const { consultId } = await params;
  return <ConsultRoom key={consultId} consultId={consultId} />;
}
