"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";

type GoogleIdentity = {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        callback: (response: { credential: string }) => void;
      }) => void;
      renderButton: (
        element: HTMLElement,
        options: {
          theme: "outline" | "filled_blue" | "filled_black";
          size: "large" | "medium" | "small";
          shape: "rectangular" | "pill" | "circle" | "square";
          text: "signin_with" | "signup_with" | "continue_with" | "signin";
          logo_alignment: "left" | "center";
          width: number;
        }
      ) => void;
    };
  };
};

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";

function GoogleMark() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.88-3c-1.07.72-2.44 1.15-4.05 1.15-3.12 0-5.77-2.1-6.72-4.94H1.27v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.31a7.2 7.2 0 0 1 0-4.62v-3.1H1.27a12 12 0 0 0 0 10.82l4.01-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.6 4.58 1.8l3.43-3.43C17.94 1.19 15.23 0 12 0A12 12 0 0 0 1.27 6.59l4.01 3.1C6.23 6.85 8.88 4.75 12 4.75Z"
      />
    </svg>
  );
}

interface GoogleSignInButtonProps {
  isLightTheme: boolean;
  disabled?: boolean;
  compact?: boolean;
  onCredential: (credential: string) => Promise<void>;
  onError: (message: string) => void;
}

export function GoogleSignInButton({
  isLightTheme,
  disabled = false,
  compact = false,
  onCredential,
  onError,
}: GoogleSignInButtonProps) {
  const [googleReady, setGoogleReady] = useState(
    () => typeof window !== "undefined" && Boolean(window.google?.accounts?.id)
  );
  const [containerWidth, setContainerWidth] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLDivElement>(null);
  const onCredentialRef = useRef(onCredential);

  useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !wrapperRef.current) return;
    const node = wrapperRef.current;
    const updateWidth = () => {
      const next = Math.round(node.clientWidth);
      if (next > 0) {
        setContainerWidth((prev) => (Math.abs(prev - next) >= 2 ? next : prev));
      }
    };
    const observer = new ResizeObserver(updateWidth);
    observer.observe(node);
    const raf = window.requestAnimationFrame(updateWidth);
    return () => {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !googleReady || !window.google?.accounts?.id || !buttonRef.current) {
      return;
    }
    const target = buttonRef.current;
    const width = Math.round(
      Math.min(400, Math.max(240, containerWidth || target.clientWidth || 360))
    );
    target.replaceChildren();
    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: ({ credential }) => {
        void onCredentialRef.current(credential);
      },
    });
    window.google.accounts.id.renderButton(target, {
      theme: isLightTheme ? "outline" : "filled_black",
      size: "large",
      shape: "rectangular",
      text: "continue_with",
      logo_alignment: "center",
      width,
    });
  }, [googleReady, isLightTheme, containerWidth]);

  const heightClass = compact ? "h-10" : "h-11";
  const minHeightClass = compact ? "min-h-[40px]" : "min-h-[44px]";

  const fallbackClass = isLightTheme
    ? `flex ${heightClass} w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 shadow-xs transition-colors hover:border-[#14213D]/40 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-55`
    : `flex ${heightClass} w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border border-white/15 bg-[#0B1222] px-4 text-sm font-semibold text-[#F1F5F9] transition-colors hover:border-[#14B8A6]/50 hover:bg-[#162033] disabled:cursor-not-allowed disabled:opacity-55`;

  if (!GOOGLE_CLIENT_ID) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() =>
          onError(
            "Google sign-in is not enabled on this deployment yet. Please continue with your email and password."
          )
        }
        className={fallbackClass}
      >
        <GoogleMark />
        <span>Continue with Google</span>
      </button>
    );
  }

  return (
    <div ref={wrapperRef} className="relative w-full">
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onReady={() => setGoogleReady(true)}
      />
      <div
        className={`relative flex ${minHeightClass} w-full items-center justify-center overflow-hidden rounded-xl border transition-colors ${
          isLightTheme
            ? "border-slate-300 bg-white"
            : "border-white/15 bg-[#131314]"
        } ${disabled ? "pointer-events-none opacity-55" : ""}`}
        aria-label="Continue with Google"
      >
        {!googleReady && (
          <div
            className={`flex ${heightClass} w-full items-center justify-center gap-2.5 px-4 text-sm font-medium ${
              isLightTheme ? "text-slate-600" : "text-slate-300"
            }`}
          >
            <GoogleMark />
            <span>Loading Google sign-in…</span>
          </div>
        )}
        <div
          ref={buttonRef}
          className={`flex w-full justify-center ${googleReady ? "" : "hidden"}`}
        />
      </div>
    </div>
  );
}
