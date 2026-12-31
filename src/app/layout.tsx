import type { ReactNode } from 'react';
import { Schibsted_Grotesk, Spline_Sans_Mono } from 'next/font/google';
import './globals.css';
const sans = Schibsted_Grotesk({ subsets: ['latin'], variable: '--sans' });
const mono = Spline_Sans_Mono({ subsets: ['latin'], variable: '--mono' });
export const metadata = { title: 'GateDrill', description: 'Approval gates for AI agents that keep testing themselves.' };
export default ({ children }: { children: ReactNode }) => <html lang="en" className={`${sans.variable} ${mono.variable}`}><body>{children}</body></html>;
