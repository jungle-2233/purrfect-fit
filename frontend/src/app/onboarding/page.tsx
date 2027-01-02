import { BuyerOnly } from "@/components/BuyerOnly";
import { AuthHeader } from "@/features/auth/components/AuthHeader";
import { OnboardingFlow } from "@/features/onboarding/components/OnboardingFlow";

export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  const { next } = await searchParams;
  const order = typeof next === "string" && (next === "/order" || next.startsWith("/order?"))
    ? next : undefined;
  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-white text-foreground">
      <AuthHeader actionLabel="나중에 둘러보기" actionHref={order ?? "/pet-agent"} />
      <BuyerOnly>
        <OnboardingFlow order={order} />
      </BuyerOnly>
    </div>
  );
}
