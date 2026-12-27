import type { ReactNode } from "react";

const make = (paths: ReactNode) =>
  function Icon({ size = 24 }: { size?: number }) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {paths}
      </svg>
    );
  };

export const PulseIcon = make(<path d="M2 13h5l2.5-8 4.5 14 2.5-6H22" />);
export const ScaleIcon = make(<><path d="M4 5h16l-1.5 15h-13z" /><path d="M8.5 9.5a5 5 0 0 1 7 0L12 12.5z" /></>);
export const ChartIcon = make(<><path d="M3 20h18" /><path d="M5 15l4.5-5 4 3L20 5" /></>);
export const ListIcon = make(<><path d="M9 6h12M9 12h12M9 18h12" /><path d="M4 6h.01M4 12h.01M4 18h.01" /></>);
export const GearIcon = make(<><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.5" /><circle cx="8" cy="17" r="2.5" /></>);
export const PlusIcon = make(<path d="M12 5v14M5 12h14" />);
export const MinusIcon = make(<path d="M5 12h14" />);
export const BackIcon = make(<path d="M15 5l-7 7 7 7" />);
export const NextIcon = make(<path d="M9 5l7 7-7 7" />);
export const CloseIcon = make(<path d="M6 6l12 12M18 6L6 18" />);
export const CameraIcon = make(<><path d="M3 8h4l2-3h6l2 3h4v11H3z" /><circle cx="12" cy="13" r="3.5" /></>);
export const ImageIcon = make(<><path d="M3 5h18v14H3z" /><path d="M3 16l5-5 4 4 3-3 6 5" /><path d="M16 9h.01" /></>);
export const TrashIcon = make(<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />);
export const CheckIcon = make(<path d="M4 12.5l5 5L20 6.5" />);
export const DownIcon = make(<path d="M5 9l7 7 7-7" />);
export const SearchIcon = make(<><circle cx="11" cy="11" r="6.5" /><path d="M16 16l5 5" /></>);
