import type { Metadata, Viewport } from 'next';
import { Cousine, JetBrains_Mono, Plus_Jakarta_Sans, Roboto, Tinos } from 'next/font/google';
import './globals.css';

const tinos = Tinos({ subsets: ['latin'], weight: ['400'], variable: '--font-tinos', display: 'swap' });
const roboto = Roboto({ subsets: ['latin'], weight: ['400', '500', '700'], variable: '--font-roboto', display: 'swap' });
const cousine = Cousine({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-cousine', display: 'swap' });
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});
const jetbrains = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains',
  display: 'swap',
});

const description = 'Vise turns out-of-range liquidity on Uniswap v4 into collateral for fixed-premium options.';

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.PUBLIC_APP_URL?.trim() ||
      (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000'),
  ),
  title: { default: 'Vise / Options from idle liquidity', template: '%s / Vise' },
  description,
  openGraph: {
    title: 'Vise / Options from idle liquidity',
    description,
    images: [{ url: '/brand/vise-social-card.png', width: 1200, height: 630, alt: 'Vise. Options from idle liquidity.' }],
  },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = { themeColor: '#07080b' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${tinos.variable} ${roboto.variable} ${cousine.variable} ${jakarta.variable} ${jetbrains.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
