import type { SVGProps } from "react";

/** One stroke style for every icon: 24px grid, rounded, in the text's own colour. Decorative; the words beside them carry the meaning. */
function Icon({ children, size = 20, ...rest }: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0" {...rest}>
      {children}
    </svg>
  );
}
type Props = { size?: number; className?: string };

export const PlusIcon = (p: Props) => <Icon strokeWidth="2.5" {...p}><path d="M12 5v14M5 12h14" /></Icon>;
export const MinusIcon = (p: Props) => <Icon strokeWidth="2.5" {...p}><path d="M5 12h14" /></Icon>;
export const CloseIcon = (p: Props) => <Icon {...p}><path d="M6 6l12 12M18 6L6 18" /></Icon>;
export const CheckIcon = (p: Props) => <Icon strokeWidth="2.5" {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></Icon>;
export const SearchIcon = (p: Props) => <Icon {...p}><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></Icon>;
export const BagIcon = (p: Props) => <Icon {...p}><path d="M6 8h12l1 12H5L6 8z" /><path d="M9 8V6.5a3 3 0 016 0V8" /></Icon>;
export const TableIcon = (p: Props) => <Icon {...p}><path d="M3 8h18M5 8l-1 11M19 8l1 11M12 8v11" /></Icon>;
export const CarIcon = (p: Props) => <Icon {...p}><path d="M4 16v-3.5L6.2 7.6A2 2 0 018 6.5h8a2 2 0 011.8 1.1L20 12.5V16a1 1 0 01-1 1H5a1 1 0 01-1-1zM4.5 12.5h15" /><circle cx="8" cy="17.5" r="1.8" /><circle cx="16" cy="17.5" r="1.8" /></Icon>;
export const BellIcon = (p: Props) => <Icon {...p}><path d="M6 16v-5a6 6 0 0112 0v5l1.5 2h-15L6 16z" /><path d="M10 20.5a2 2 0 004 0" /></Icon>;
export const ReceiptIcon = (p: Props) => <Icon {...p}><path d="M6 3.5h12v17l-2.4-1.6-2.4 1.6-2.4-1.6-2.4 1.6L6 20.5v-17z" /><path d="M9 8.5h6M9 12.5h6" /></Icon>;
export const CardIcon = (p: Props) => <Icon {...p}><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M3 10h18M7 14.5h4" /></Icon>;
export const ClockIcon = (p: Props) => <Icon {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Icon>;
export const PinIcon = (p: Props) => <Icon {...p}><path d="M12 21s7-6.2 7-11.5a7 7 0 10-14 0C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></Icon>;
export const PhoneOffIcon = (p: Props) => <Icon {...p}><rect x="7" y="3" width="10" height="18" rx="2" /><path d="M4 4l16 16" /></Icon>;
export const PrintIcon = (p: Props) => <Icon {...p}><path d="M7 9V4h10v5M7 17H4.5v-6a2 2 0 012-2h11a2 2 0 012 2v6H17" /><path d="M7 14h10v6H7z" /></Icon>;
export const StarIcon = ({ size = 20, className = "" }: Props) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true" className={`shrink-0 ${className}`}>
    <path d="M12 2.8l2.8 5.8 6.4.9-4.6 4.4 1.1 6.3L12 17.2l-5.7 3 1.1-6.3L2.8 9.5l6.4-.9L12 2.8z" />
  </svg>
);
