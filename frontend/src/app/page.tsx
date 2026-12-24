import { ShopHeader } from "@/components/ShopHeader";
import { HomeShowcase } from "@/components/HomeShowcase";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col">
      <ShopHeader />
      <main className="flex-1">
        <HomeShowcase />
      </main>
    </div>
  );
}
