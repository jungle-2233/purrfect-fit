import { AuthHeader } from "@/features/auth/components/AuthHeader";
import { OnboardingFlow } from "@/features/onboarding/components/OnboardingFlow";

export default function OnboardingPage() {
  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-white text-foreground">
      <AuthHeader actionLabel="나중에 둘러보기" actionHref="/" />
      <OnboardingFlow />
    </div>
  );
}
