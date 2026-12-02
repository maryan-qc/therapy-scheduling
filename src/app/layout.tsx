import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { cookies } from "next/headers";
import { readTheme, THEME_COOKIE, themeAttribute } from "@/lib/theme";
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

// Тема з cookie, яку ставить перемикач у шапці (ADR 0005): атрибут data-theme на <html> рендерить уже сервер, тож
// вибрана тема є з першого кадру. Для System атрибута немає — діє prefers-color-scheme.
export default async function RootLayout({ children }: LayoutProps<"/">) {
  const theme = readTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html
      lang="en"
      data-theme={themeAttribute(theme)}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <LiveRefresh />
      </body>
    </html>
  );
}
