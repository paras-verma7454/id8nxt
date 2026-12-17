import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ops Morning Dashboard",
  description:
    "Thirty days of service usage turned into a morning brief an operations lead can act on.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
