import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { LiveRefresh } from "./_components/live-refresh";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Therapy scheduling",
  description: "Slot holds and therapist schedules for a therapy practice",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <LiveRefresh />
      </body>
    </html>
  );
}
