import type { Metadata } from "next";
import "./globals.css";
import "./management.css";
import "./workout-analysis.css";
import "./goals.css";
import "./athlete-races.css";
export const metadata: Metadata = {
  title: "CoachPulse Garmin | Inteligencia esportiva",
  description:
    "Seu treinamento, recuperacao e evolucao em uma unica perspectiva.",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
