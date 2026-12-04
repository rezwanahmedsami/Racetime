import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'RaceTime' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body onContextMenu={undefined}>{children}</body>
    </html>
  );
}
