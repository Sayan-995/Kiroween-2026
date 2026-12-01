import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "SyncEngine — Skeleton Crew | One Lean Template, Two Apps",
  description:
    "A lean, readable skeleton code template for real-time apps, proven by two distinct applications: the AeroBoard collaborative whiteboard and the Genx0 multiplayer FPS. Kiroween 2026.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen antialiased selection:bg-[#8747ff]/40 selection:text-white">
        {children}
      </body>
    </html>
  );
}
