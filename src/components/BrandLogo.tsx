"use client";

import { useState } from "react";

export function BrandLogo() {
  const [logoMissing, setLogoMissing] = useState(false);

  if (!logoMissing) {
    return (
      // Responsive sizing for 1408x768 logo.jfif across mobile, tablet, and desktop.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src="/logo.jfif"
        alt="CushionFi"
        width={1408}
        height={768}
        className="h-14 w-auto max-w-45 object-contain sm:h-16 sm:max-w-55 md:h-20 md:max-w-65 lg:h-24 lg:max-w-75"
        onError={() => setLogoMissing(true)}
      />
    );
  }

  return (
    <span className="inline-flex items-center gap-2.5" aria-label="CushionFi">
      <svg
        width="44"
        height="44"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="2" y="2" width="32" height="32" rx="9" stroke="currentColor" strokeWidth="2" className="text-(--brand)" />
        <path
          d="M18 8L26 12V18.5C26 23.2 22.5 26.9 18 28.5C13.5 26.9 10 23.2 10 18.5V12L18 8Z"
          stroke="currentColor"
          strokeWidth="2"
          className="text-(--brand)"
        />
        <path
          d="M14 18.5H22"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          className="text-foreground"
        />
      </svg>
    </span>
  );
}
