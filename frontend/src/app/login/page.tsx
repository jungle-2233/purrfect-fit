import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthHeader } from "@/features/auth/components/AuthHeader";
import { LoginForm } from "@/features/auth/components/LoginForm";
import { HomeFooter } from "@/features/catalog/components/HomeFooter";

export const metadata: Metadata = { title: "로그인 | 이렇개딱맞냥" };

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col bg-white text-[#1f1917]">
      <AuthHeader />
      <main className="flex flex-1 items-start justify-center bg-white">
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </main>
      <HomeFooter />
    </div>
  );
}
