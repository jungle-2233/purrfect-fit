import { ReportListPage } from "@/features/penpal/components/admin/ReportListPage";

export default async function PenpalReportsRoute({ searchParams }: PageProps<"/admin/penpal-reports">) {
  const { status: asked, page: askedPage } = await searchParams;
  const status = asked === "handled" ? "handled" : "received";
  const page = Math.max(1, Math.trunc(Number(askedPage)) || 1);
  return <ReportListPage key={`${status}-${page}`} status={status} page={page} />;
}
