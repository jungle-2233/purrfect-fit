import { ReportDetailPage } from "@/features/penpal/components/admin/ReportDetailPage";

export default async function PenpalReportRoute({ params }: PageProps<"/admin/penpal-reports/[reportId]">) {
  const { reportId } = await params;
  return <ReportDetailPage key={reportId} reportId={reportId} />;
}
