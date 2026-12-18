import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PatchGuard — 3-Layer SecOps Audit Console",
  description:
    "Conformal ML risk routing, autonomous MCP + Gemini auditing, and deterministic sandbox proof oracle for FinTech PR security.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="font-sans antialiased selection:bg-cyan-500/30 selection:text-cyan-100">
        {children}
      </body>
    </html>
  );
}
