import React from 'react';
type P = { size?: number; className?: string };
const S = ({ size = 16, className, children }: P & { children: React.ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={className}>{children}</svg>
);
export const IconOptimal = (p: P) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="m8.5 12 2.5 2.5 4.5-5" /></S>;
export const IconWarning = (p: P) => <S {...p}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4" /><path d="M12 17h.01" /></S>;
export const IconAlarm = (p: P) => <S {...p}><polygon points="7.9 2 16.1 2 22 7.9 22 16.1 16.1 22 7.9 22 2 16.1 2 7.9" /><path d="m15 9-6 6" /><path d="m9 9 6 6" /></S>;
export const IconPaused = (p: P) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="M10 15V9" /><path d="M14 15V9" /></S>;
export const IconCycle = (p: P) => <S {...p}><path d="M21 3v5h-5" /><path d="M3 12a9 9 0 0 1 15-6.7L21 8" /><path d="M3 21v-5h5" /><path d="M21 12a9 9 0 0 1-15 6.7L3 16" /></S>;
export const IconBell = (p: P) => <S {...p}><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" /></S>;
export const IconSearch = (p: P) => <S {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></S>;
export const IconGrid = (p: P) => <S {...p}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></S>;
export const IconExport = (p: P) => <S {...p}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5" /><path d="M12 15V3" /></S>;
export const IconSliders = (p: P) => <S {...p}><path d="M4 21v-7" /><path d="M4 10V3" /><path d="M12 21v-9" /><path d="M12 8V3" /><path d="M20 21v-5" /><path d="M20 12V3" /><path d="M2 14h4" /><path d="M10 8h4" /><path d="M18 16h4" /></S>;
export const IconX = (p: P) => <S {...p}><path d="M18 6 6 18" /><path d="m6 6 12 12" /></S>;
export const IconPlus = (p: P) => <S {...p}><path d="M12 5v14" /><path d="M5 12h14" /></S>;
export const IconMinus = (p: P) => <S {...p}><path d="M5 12h14" /></S>;
export const IconPause = (p: P) => <S {...p}><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></S>;
export const IconPlay = (p: P) => <S {...p}><polygon points="6 4 20 12 6 20 6 4" /></S>;
export const IconDrop = (p: P) => <S {...p}><path d="M12 2.7 17.7 8.4a8 8 0 1 1-11.3 0z" /></S>;
export const IconBack = (p: P) => <S {...p}><path d="m15 18-6-6 6-6" /></S>;
export const IconCheck = (p: P) => <S {...p}><path d="M20 6 9 17l-5-5" /></S>;
export const IconFlask = (p: P) => <S {...p}><path d="M9 3h6" /><path d="M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3" /><path d="M7 15h10" /></S>;
