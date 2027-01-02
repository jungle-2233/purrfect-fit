import { WalkReportDetailPage } from "@/features/walk/components/admin/WalkReportDetailPage";

export default async function WalkReportRoute({ params }: PageProps<"/admin/walk-reports/[reportId]">) {
  const { reportId } = await params;
  return <WalkReportDetailPage key={reportId} reportId={reportId} />;
}
