import type { ReactNode } from "react";
import { IBM_Plex_Mono, Inter, Noto_Sans_Tamil } from "next/font/google";
import { OperationProgressProvider } from "@/components/ui/OperationProgressProvider";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

const notoSansTamil = Noto_Sans_Tamil({
  subsets: ["tamil"],
  weight: ["400", "500", "600"],
  variable: "--font-tamil",
  display: "swap",
});

export const metadata = {
  title: "ProofShift — Manufacturing Recovery Intelligence",
  description: "Know what to verify. Know when to act. Evidence-driven procurement recovery engine.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${ibmPlexMono.variable} ${notoSansTamil.variable}`}>
      <body className="min-h-screen bg-canvas text-on-surface antialiased selection:bg-primary-container selection:text-on-primary-container">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-on-primary"
        >
          Skip to main content
        </a>
        <OperationProgressProvider>{children}</OperationProgressProvider>
      </body>
    </html>
  );
}
