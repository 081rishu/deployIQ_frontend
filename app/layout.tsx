import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DeployIQ | AI opportunity assessment",
  description: "A careful AI opportunity assessment for operational workflows.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
