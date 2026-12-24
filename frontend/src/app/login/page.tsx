import { ShopHeader } from "@/components/ShopHeader";
import { LoginForm } from "@/features/auth/components/LoginForm";

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <ShopHeader />
      <main className="flex flex-1 items-start">
        <LoginForm />
      </main>
    </div>
  );
}
