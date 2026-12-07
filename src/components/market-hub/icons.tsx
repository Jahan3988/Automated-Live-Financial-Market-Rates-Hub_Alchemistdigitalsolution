import type { SVGProps } from "react";

export type IconName =
  | "grid"
  | "chart"
  | "database"
  | "search"
  | "refresh"
  | "sun"
  | "moon"
  | "menu"
  | "close"
  | "chevron"
  | "arrow-up-right"
  | "arrow-down-right"
  | "clock"
  | "external"
  | "bell"
  | "globe"
  | "activity"
  | "shield"
  | "currency"
  | "gold"
  | "crypto"
  | "stock"
  | "silver"
  | "fuel"
  | "check"
  | "info"
  | "filter"
  | "calendar"
  | "spark";

interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number;
}

export function Icon({ name, size = 18, ...props }: IconProps) {
  const shared = {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 1.65,
  };

  let artwork;
  switch (name) {
    case "grid":
      artwork = <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>;
      break;
    case "chart":
      artwork = <><path d="M3 19.5h18" /><path d="m5 15 4-4 3 2 6-7 2 2" /><path d="M18 6h2v2" /></>;
      break;
    case "database":
      artwork = <><ellipse cx="12" cy="5.5" rx="8" ry="3" /><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13" /><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></>;
      break;
    case "search":
      artwork = <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>;
      break;
    case "refresh":
      artwork = <><path d="M20 7v5h-5" /><path d="M4 17v-5h5" /><path d="M5.7 9a7 7 0 0 1 11.6-2L20 12" /><path d="M18.3 15a7 7 0 0 1-11.6 2L4 12" /></>;
      break;
    case "sun":
      artwork = <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2.5 12h2m15 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></>;
      break;
    case "moon":
      artwork = <path d="M20.4 15.3A8.8 8.8 0 0 1 8.7 3.6 8.9 8.9 0 1 0 20.4 15.3Z" />;
      break;
    case "menu":
      artwork = <><path d="M4 7h16M4 12h16M4 17h16" /></>;
      break;
    case "close":
      artwork = <><path d="m6 6 12 12M18 6 6 18" /></>;
      break;
    case "chevron":
      artwork = <path d="m7 10 5 5 5-5" />;
      break;
    case "arrow-up-right":
      artwork = <><path d="M7 17 17 7M8 7h9v9" /></>;
      break;
    case "arrow-down-right":
      artwork = <><path d="M7 7 17 17M8 17h9V8" /></>;
      break;
    case "clock":
      artwork = <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>;
      break;
    case "external":
      artwork = <><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" /></>;
      break;
    case "bell":
      artwork = <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>;
      break;
    case "globe":
      artwork = <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" /></>;
      break;
    case "activity":
      artwork = <><path d="M3 12h4l3-8 4 16 3-8h4" /></>;
      break;
    case "shield":
      artwork = <><path d="M12 3 20 6v5c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6l8-3Z" /><path d="m9 12 2 2 4-4" /></>;
      break;
    case "currency":
      artwork = <><path d="M4 7h16M4 17h16" /><path d="M8 4v16M16 4v16" /><circle cx="12" cy="12" r="2" /></>;
      break;
    case "gold":
      artwork = <><path d="m12 3 8 5-8 13L4 8l8-5Z" /><path d="m4 8 8 2 8-2M12 10v11" /></>;
      break;
    case "crypto":
      artwork = <><path d="m12 3 7 4v10l-7 4-7-4V7l7-4Z" /><path d="m9 9 2-1h2a2 2 0 0 1 0 4h-2m0 0h2a2 2 0 0 1 0 4h-2l-2-1m2-9v10m3-8 1 1m-1 5 1 1" /></>;
      break;
    case "stock":
      artwork = <><path d="M4 19V5M4 19h17" /><path d="m7 15 3-4 3 2 5-7" /></>;
      break;
    case "silver":
      artwork = <><circle cx="12" cy="12" r="8.5" /><path d="M7 15c2-1 3-5 5-6s3 0 5-2" /><path d="M7 18h10" /></>;
      break;
    case "fuel":
      artwork = <><path d="M5 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M3 21h15" /><path d="M8 7h5v5H8zM16 9h2l2 3v5a2 2 0 0 0 4 0v-4" /></>;
      break;
    case "check":
      artwork = <path d="m5 12 4 4L19 6" />;
      break;
    case "info":
      artwork = <><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" /></>;
      break;
    case "filter":
      artwork = <><path d="M4 7h16M7 12h10m-7 5h4" /><circle cx="8" cy="7" r="1.5" /><circle cx="15" cy="12" r="1.5" /></>;
      break;
    case "calendar":
      artwork = <><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M7 3v4m10-4v4M3.5 10h17" /></>;
      break;
    case "spark":
      artwork = <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" /></>;
      break;
  }

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      {...shared}
      {...props}
    >
      {artwork}
    </svg>
  );
}
