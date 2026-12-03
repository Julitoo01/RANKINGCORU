const Svg = ({ children }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {children}
  </svg>
);
const IconRanking = () => (
  <Svg>
    <path d="M7 4h10v4a5 5 0 0 1-10 0V4Z" />
    <path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5" />
    <path d="M12 13v4M8.5 20h7M10 17h4v3h-4z" />
  </Svg>
);
const IconPlay = () => (
  <Svg>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M5.2 7.5c3.3 1.2 4.8 3.4 4.8 6.5M18.8 16.5c-3.3-1.2-4.8-3.4-4.8-6.5" />
  </Svg>
);
const IconMatches = () => (
  <Svg>
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="M8 9h8M8 12.5h8M8 16h5" />
  </Svg>
);
const IconAdmin = () => (
  <Svg>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.6 1.6M7.6 16.4 6 18M18 18l-1.6-1.6M7.6 7.6 6 6" />
  </Svg>
);
const IconBell = () => (
  <Svg>
    <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2H4.5l1.5-2Z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </Svg>
);
const IconUsers = () => (
  <Svg>
    <circle cx="9" cy="8.5" r="3.2" />
    <path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" />
    <path d="M16 5.6a3 3 0 0 1 0 5.8M17.5 14.3c1.7.6 2.8 2.2 3 4.7" />
  </Svg>
);
const IconCheck = () => (
  <Svg>
    <circle cx="12" cy="12" r="8.5" />
    <path d="m8.2 12.3 2.5 2.5 5.1-5.3" />
  </Svg>
);
const IconAlert = () => (
  <Svg>
    <path d="M12 4 21 19.5H3L12 4Z" />
    <path d="M12 10v4.2M12 17.2v.1" />
  </Svg>
);
const IconEuro = () => (
  <Svg>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M15.5 8.6a4 4 0 1 0 0 6.8M7.5 11h6M7.5 13.3h5" />
  </Svg>
);
const IconPen = () => (
  <Svg>
    <path d="M5 19l1-4 9.5-9.5a2.1 2.1 0 0 1 3 3L9 18l-4 1Z" />
    <path d="m14 7 3 3" />
  </Svg>
);

export {
  IconRanking,
  IconPlay,
  IconMatches,
  IconAdmin,
  IconBell,
  IconUsers,
  IconCheck,
  IconAlert,
  IconEuro,
  IconPen,
};
