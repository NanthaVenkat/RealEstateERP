import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: { default: "BBIT Partner ERP", template: "%s · BBIT Partner ERP" },
  description: "Bright Bridge InfoTech — Real Estate Partner ERP",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={inter.variable}>
      <body className="font-sans">{children}</body>
    </html>
  );
}
