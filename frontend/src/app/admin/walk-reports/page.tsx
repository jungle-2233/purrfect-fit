import { WalkReportListPage } from "@/features/walk/components/admin/WalkReportListPage";

export default async function WalkReportsRoute({ searchParams }: PageProps<"/admin/walk-reports">) {
  const { status: asked, page: askedPage } = await searchParams;
  const status = asked === "handled" ? "handled" : "received";
  const page = Math.max(1, Math.trunc(Number(askedPage)) || 1);
  return <WalkReportListPage key={`${status}-${page}`} status={status} page={page} />;
}
