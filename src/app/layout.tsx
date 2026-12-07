import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "HRM Proxy™ — Browse smarter", description: "A smarter workspace for browsing and understanding web pages.", applicationName: "HRM Proxy" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="ar" dir="rtl"><body>{children}</body></html>; }