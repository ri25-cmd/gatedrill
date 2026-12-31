import type { ReactNode } from 'react';
import { Hanken_Grotesk } from 'next/font/google';
import './globals.css';
const sans = Hanken_Grotesk({ subsets: ['latin'], variable: '--sans' });
export const metadata = { title: 'GateDrill', description: 'AI approvers start with no authority. GateDrill makes them earn it.' };
export default ({ children }: { children: ReactNode }) => <html lang="en" className={sans.variable}><body>{children}</body></html>;
