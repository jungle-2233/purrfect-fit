import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthHeader } from "@/features/auth/components/AuthHeader";
import { SignupForm } from "@/features/auth/components/SignupForm";
import { HomeFooter } from "@/features/catalog/components/HomeFooter";

export const metadata: Metadata = { title: "회원가입 | 이렇개딱맞냥" };

export default function SignupPage() {
  return (
    <div className="flex min-h-screen flex-col bg-white text-[#1f1917]">
      <AuthHeader actionLabel="로그인" actionHref="/login" />
      <main className="flex flex-1 items-start justify-center bg-white">
        <Suspense fallback={null}>
          <SignupForm />
        </Suspense>
      </main>
      <HomeFooter />
    </div>
  );
}
