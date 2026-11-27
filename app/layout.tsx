import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gazi Mail — Your next conversation",
  description: "Abdullah's private workspace for contacts, considered proposals and email delivery records.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
