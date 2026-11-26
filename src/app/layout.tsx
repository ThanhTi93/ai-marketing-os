import type { Metadata } from "next";
import { ThemeProvider } from "@/components/shared/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "AI Marketing OS",
    template: "%s | AI Marketing OS",
  },
  description:
    "Hệ điều hành đội ngũ AI Marketing chuyên nghiệp — Tập trung vào khách hàng tiềm năng chất lượng và tăng trưởng doanh thu.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
