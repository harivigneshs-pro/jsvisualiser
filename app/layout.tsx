import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "JS Runtime Observatory — Event Loop & Call Stack Visualizer",
  description:
    "Interactive JavaScript runtime debugger visualizing the Call Stack, Web APIs, Microtask Queue, Macrotask Queue, Promises, and async/await step-by-step.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased dark">
      <body className="min-h-full flex flex-col bg-[#060911] text-slate-100 font-sans selection:bg-teal-500/30 selection:text-teal-200">
        {children}
      </body>
    </html>
  );
}
