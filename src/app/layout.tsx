import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";

import { ThemeProvider } from "@/providers/theme-provider"
import { ClerkProvider } from "@clerk/nextjs";
// Toasts: the Sakuga toast (public/sakuga-vfx), themed in globals.css.
import { SakugaToaster } from "@/components/sakuga/SakugaToaster";
import { ConsoleBanner } from "@/components/ReusableComponent/ConsoleBanner";
 
const manrope = Manrope ({
  subsets: ['latin'], 
  variable:'--font-manrope'
})

export const metadata: Metadata = {
  title: "STS - Clerk Next.js App",
  description: "A Next.js app with Clerk authentication",
};

// resizes-content: on Android the on-screen keyboard shrinks the layout (and 100dvh) instead of
// covering it, so fixed headers and composers stay visible. iOS ignores it; the Messages panel
// follows window.visualViewport for that (CurvedPanel).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider afterSignOutUrl="/sign-in">
      <html lang="en" suppressHydrationWarning>
        <body
          className={`${manrope.variable} ${manrope.variable} antialiased`}
          suppressHydrationWarning
        >
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
          >
            {children}
            <SakugaToaster />
            <ConsoleBanner />
          </ThemeProvider>
        </body>
      </html>
    </ClerkProvider>
  );
}
