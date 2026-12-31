import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Slotwise — appointments that run on time",
    template: "%s · Slotwise",
  },
  description: "A calmer way for independent providers and teams to schedule appointments and secure deposits.",
  applicationName: "Slotwise",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">{children}</body>
    </html>
  );
}
