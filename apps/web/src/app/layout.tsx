import type { Metadata } from "next";
import { Mulish, Source_Serif_4 } from "next/font/google";
import "./globals.css";

const sans = Mulish({ variable: "--font-mulish", subsets: ["latin"] });
const serif = Source_Serif_4({ variable: "--font-source-serif", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "What I Know",
  description: "Ask questions of your own documents and see where every answer came from.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
