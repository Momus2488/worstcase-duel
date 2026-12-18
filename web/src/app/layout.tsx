import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "WorstCaseDuel — Red-Blue Adversarial Complexity & Data-Structure Engine",
  description:
    "Zero-instrumentation red-blue adversarial arena: DeepSeek Red Team breaks algorithmic complexity with worst-case inputs; Gemini Blue Team optimizes data structures under a deterministic physical timing and differential equivalence oracle.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable} dark`}>
      <body className="min-h-screen bg-arena-bg font-sans text-slate-100 antialiased selection:bg-arena-blue/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
