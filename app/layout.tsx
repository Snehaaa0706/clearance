import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Marks";
import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Clearance: how long until your OAuth app is ready", template: "%s | Clearance" },
  description: "Setup and approval guides for provider OAuth apps. What it takes, how long it takes, and what to do when you are stuck.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body>
        <header className="top">
          <Link href="/" className="mark"><Logo />Clearance</Link>
          <nav>
            <Link href="/#library">Library</Link>
            <Link href="/#cli">CLI</Link>
            <Link href="/evidence">How we check</Link>
          </nav>
        </header>
        <main>{children}</main>
        <footer>
          <p>Not affiliated with any provider named here. Rules change, so open the source before you commit to a date.</p>
        </footer>
      </body>
    </html>
  );
}
