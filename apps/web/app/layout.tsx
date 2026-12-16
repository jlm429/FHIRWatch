import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Connection overview | FHIRWatch",
  description: "Check the connection to your simulated FHIR hospital.",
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
