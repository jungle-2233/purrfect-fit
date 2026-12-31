import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AdminFrame } from "@/features/penpal/components/admin/AdminFrame";

export const metadata: Metadata = { title: "관리자 | 이렇개딱맞냥" };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminFrame>{children}</AdminFrame>;
}
