import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Population explorer | FHIRWatch",
  description:
    "Explore synthetic patient populations and inspect evidence from a simulated FHIR hospital.",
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
