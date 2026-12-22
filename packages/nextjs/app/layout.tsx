import { Geist_Mono, Inter, Raleway } from "next/font/google";
import "@rainbow-me/rainbowkit/styles.css";
import "@scaffold-ui/components/styles.css";
import { ThemeProvider } from "next-themes";
import { ScaffoldEthAppWithProviders } from "~~/components/ScaffoldEthAppWithProviders";
import "~~/styles/globals.css";
import { getMetadata } from "~~/utils/scaffold-eth/getMetadata";

const sans = Inter({ subsets: ["latin"], variable: "--font-inter" });
const heading = Raleway({ subsets: ["latin"], variable: "--font-raleway" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export const metadata = getMetadata({
  title: "Guardify",
  description: "A wallet for AI agents that limits how much they spend, and also where. Live on Base Sepolia.",
});

const ScaffoldEthApp = ({ children }: { children: React.ReactNode }) => {
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${heading.variable} ${mono.variable}`}>
      <body>
        <ThemeProvider forcedTheme="light" defaultTheme="light" enableSystem={false} storageKey="guardify-theme">
          <ScaffoldEthAppWithProviders>{children}</ScaffoldEthAppWithProviders>
        </ThemeProvider>
      </body>
    </html>
  );
};

export default ScaffoldEthApp;
