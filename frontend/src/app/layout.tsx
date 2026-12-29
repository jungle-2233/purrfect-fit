import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { CartDialog } from "@/components/CartDialog";
import { CartMergeNotice } from "@/features/cart/components/CartMergeNotice";
import { CartScreen } from "@/features/cart/components/CartScreen";
import { TalkNotice } from "@/features/pet-agent/components/TalkNotice";
import { EarlyOutfits } from "@/features/pet-agent/try-on/EarlyOutfits";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "이렇개딱맞냥",
  description: "AI 펫 쇼핑몰",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ko"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col has-[dialog:modal]:overflow-hidden">
        <CartMergeNotice />
        <CartDialog content={<CartScreen popup />}>{children}</CartDialog>
        <TalkNotice />
        <EarlyOutfits />
      </body>
    </html>
  );
}
