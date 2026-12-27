import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/context/AuthContext";

export const metadata: Metadata = {
  metadataBase: new URL("https://console.viacodos.com"),
  title: {
    default: "Codos Console | AI Voice and LLM Orchestration",
    template: "%s | Codos Console",
  },
  description:
    "Codos Console by Via Codos (PVT) LTD lets teams deploy, monitor, and scale AI Call Colleagues and multi-model LLM services through one enterprise account.",
  keywords: [
    "SaaS platform",
    "best SaaS platform",
    "enterprise SaaS platform",
    "Codos Console",
    "Via Codos",
    "Via Codos PVT LTD",
    "AI Call Colleague",
    "conversational voice AI",
    "LLM routing service",
    "AI voice agent platform",
    "unified developer console",
    "ElevenLabs alternative",
    "Twilio alternative",
    "voice AI customer service",
    "multi-model LLM gateway",
  ],
  authors: [{ name: "Via Codos (PVT) LTD", url: "https://viacodos.com" }],
  creator: "Via Codos (PVT) LTD",
  publisher: "Via Codos (PVT) LTD",
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  alternates: {
    canonical: "https://console.viacodos.com",
  },
  icons: {
    icon: [
      { url: "/assets/codos-tab-logo-blue.png", type: "image/png" },
      { url: "/icon.png", type: "image/png", sizes: "64x64" },
    ],
    shortcut: "/assets/codos-tab-logo-blue.png",
    apple: "/assets/codos-tab-logo-blue.png",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://console.viacodos.com",
    title: "Codos Console | AI Voice and LLM Services",
    description:
      "Access, configure, and scale AI Call Colleagues and LLM Studio from one unified console with centralized billing and real-time observability.",
    siteName: "Codos Console",
    images: [
      {
        url: "/assets/via-codos-logo.jpg",
        width: 1200,
        height: 630,
        alt: "Codos Console - Unified SaaS Platform by Via Codos",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Codos Console | Enterprise SaaS Platform for Voice AI and LLMs",
    description:
      "Deploy autonomous voice agents and resilient multi-model LLM services with Codos Console.",
    images: ["/assets/via-codos-logo.jpg"],
    creator: "@ViaCodos",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  category: "technology",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": "https://console.viacodos.com/#organization",
        name: "Via Codos (PVT) LTD",
        url: "https://viacodos.com",
        logo: "https://console.viacodos.com/assets/via-codos-logo.jpg",
        sameAs: ["https://twitter.com/ViaCodos", "https://linkedin.com/company/viacodos"],
      },
      {
        "@type": "WebSite",
        "@id": "https://console.viacodos.com/#website",
        url: "https://console.viacodos.com",
        name: "Codos Console",
        publisher: { "@id": "https://console.viacodos.com/#organization" },
        potentialAction: {
          "@type": "SearchAction",
          target: "https://console.viacodos.com/search?q={search_term_string}",
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "SoftwareApplication",
        "@id": "https://console.viacodos.com/#software",
        name: "Codos Console SaaS Platform",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Cloud, Web",
        offers: {
          "@type": "AggregateOffer",
          priceCurrency: "USD",
          lowPrice: "0",
          highPrice: "999",
        },
        description:
          "Enterprise SaaS platform for autonomous AI Call Colleagues and multi-model LLM routing.",
        featureList: [
          "AI Call Colleague: Real-time autonomous conversational voice telephony",
          "LLM Studio: Multi-model AI routing with failover and prompt caching",
          "Unified Account Management & Consolidated Billing",
        ],
        aggregateRating: {
          "@type": "AggregateRating",
          ratingValue: "4.9",
          ratingCount: "380",
        },
      },
    ],
  };

  return (
    <html lang="en" className="dark scroll-smooth" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        {/* Restore the preference before paint, including direct console visits. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function () {
              var theme = "dark";
              try {
                if (localStorage.getItem("codos-theme") === "light") theme = "light";
              } catch {}
              document.documentElement.setAttribute("data-theme", theme);
            })();`,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body className="min-h-screen bg-[#0F172A] text-[#F1F5F9] antialiased selection:bg-[#14B8A6] selection:text-[#0F172A]">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
