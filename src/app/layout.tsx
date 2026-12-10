import type { Metadata } from 'next';
import './globals.css';
import AppShell from '@/components/AppShell';
import { getSiteUrl } from '@/lib/seo';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';

const siteUrl = getSiteUrl();
const defaultTitle = 'Scenara — AI Multi-Agent Market & Startup Simulation Platform';
const defaultDescription =
  'Test your startup idea, pricing, product strategy, or marketing campaign before you build or publish it. Simulate 15 to 100 diverse AI personas debating across multiple rounds to uncover risks, objections, and market sentiment.';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: defaultTitle,
    template: '%s | Scenara',
  },
  description: defaultDescription,
  keywords: [
    'AI market simulation',
    'multi-agent simulation',
    'startup idea validator',
    'synthetic focus group',
    'AI persona testing',
    'product validation platform',
    'market sentiment analysis',
    'Scenara',
  ],
  authors: [{ name: 'Scenara' }],
  creator: 'Scenara',
  publisher: 'Scenara',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: siteUrl,
    siteName: 'Scenara',
    title: defaultTitle,
    description: defaultDescription,
    images: [
      {
        url: '/scenara-logo.png',
        width: 1200,
        height: 630,
        alt: 'Scenara — Before You Build It, Test It.',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: defaultTitle,
    description: defaultDescription,
    images: ['/scenara-logo.png'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  icons: {
    icon: '/favicon.png',
    apple: '/icon.png',
  },
};

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      name: 'Scenara',
      url: siteUrl,
      description: defaultDescription,
    },
    {
      '@type': 'SoftwareApplication',
      name: 'Scenara',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      url: siteUrl,
      description: defaultDescription,
      offers: [
        {
          '@type': 'Offer',
          name: 'First Idea Simulation (Free)',
          price: '0',
          priceCurrency: 'USD',
        },
        {
          '@type': 'Offer',
          name: 'Idea Simulation Pass',
          price: '5.00',
          priceCurrency: 'USD',
        },
      ],
    },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-slate-50 text-slate-900 min-h-screen antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <AppShell>{children}</AppShell>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
