import React from 'react';

interface IconProps {
  className?: string;
}

/** Authentic Steam-style thumbs-up icon inside crisp square badge */
export const SteamThumbUpIcon: React.FC<{ size?: number; className?: string }> = ({
  size = 24,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <rect x="0.5" y="0.5" width="23" height="23" rx="2" fill="#213042" stroke="#2a475e" />
    <path
      d="M7.5 11.5V17.5H5.5V11.5H7.5ZM9.5 17.5V11.2L12.6 6.8C12.9 6.4 13.5 6.4 13.8 6.8C14 7.1 14 7.5 13.9 7.8L13.1 10.5H17.2C17.9 10.5 18.4 11.1 18.3 11.8L17.5 16.4C17.4 17 16.9 17.5 16.2 17.5H9.5Z"
      fill="#a4d007"
    />
  </svg>
);

/** Authentic Steam-style thumbs-down icon inside crisp square badge */
export const SteamThumbDownIcon: React.FC<{ size?: number; className?: string }> = ({
  size = 24,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <rect x="0.5" y="0.5" width="23" height="23" rx="2" fill="#213042" stroke="#2a475e" />
    <path
      d="M7.5 12.5V6.5H5.5V12.5H7.5ZM9.5 6.5V12.8L12.6 17.2C12.9 17.6 13.5 17.6 13.8 17.2C14 16.9 14 16.5 13.9 16.2L13.1 13.5H17.2C17.9 13.5 18.4 12.9 18.3 12.2L17.5 7.6C17.4 7 16.9 6.5 16.2 6.5H9.5Z"
      fill="#c94a4a"
    />
  </svg>
);

export const StatsIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <path d="M3 13V8" />
    <path d="M8 13V3" />
    <path d="M13 13V6" />
  </svg>
);

/** Crisp minimal ranked-list icon (16px, 1.5px stroke — no trophy/crown) */
export const ListRanksIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <path d="M2.5 4h1.5" />
    <path d="M6.5 4h7" />
    <path d="M2.5 8h1.5" />
    <path d="M6.5 8h7" />
    <path d="M2.5 12h1.5" />
    <path d="M6.5 12h7" />
  </svg>
);

export const LockIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <rect x="3.5" y="7" width="9" height="6.5" rx="1" />
    <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
  </svg>
);

export const TagIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <path d="M2.5 8.5V3a.5.5 0 0 1 .5-.5h5.5l5 5-5.5 5.5-5.5-5.5Z" />
    <circle cx="5.75" cy="5.75" r="0.75" fill="currentColor" stroke="none" />
  </svg>
);

export const PulseIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <path d="M1.5 8.5H4.5L6.5 3.5L9.5 12.5L11.5 8.5H14.5" />
  </svg>
);

export const ImageIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <rect x="2" y="3" width="12" height="10" rx="1" />
    <path d="M2.5 11.5 6 8l2.5 2.5 2-2 3 3" />
    <circle cx="5.5" cy="6" r="0.8" fill="currentColor" stroke="none" />
  </svg>
);

export const QuoteIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <path d="M3 5h10" />
    <path d="M3 8.5h10" />
    <path d="M3 12h6" />
  </svg>
);

export const SearchIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <circle cx="7" cy="7" r="4.5" />
    <path d="M10.5 10.5 14 14" />
  </svg>
);

export const CheckIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <path d="M3 8.5 6.5 12 13 4.5" />
  </svg>
);

export const CloseIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <path d="M4 4l8 8" />
    <path d="M12 4l-8 8" />
  </svg>
);

export const ExternalLinkIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <path d="M9.5 2.5H13.5V6.5" />
    <path d="M7 9 13.5 2.5" />
    <path d="M12 9.5V13.5H2.5V4H6.5" />
  </svg>
);

export const FlagIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <path d="M3.5 14V2.5h8.5l-1.5 3 1.5 3H3.5" />
  </svg>
);

export const CopyIcon: React.FC<IconProps> = ({ className = '' }) => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden="true"
    className={className}
  >
    <rect x="5.5" y="5.5" width="8" height="8" rx="1" />
    <path d="M10.5 5.5V2.5h-8v8h3" />
  </svg>
);
