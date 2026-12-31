import type { ReactNode } from 'react';
import { Overpass } from 'next/font/google';
import './globals.css';
const sans = Overpass({ subsets: ['latin'], variable: '--sans' });
export const metadata = { title: 'GateDrill', description: 'Test an AI approver with harmful requests before you let it approve refunds.' };
export default ({ children }: { children: ReactNode }) => <html lang="en" className={sans.variable}><body>{children}</body></html>;
