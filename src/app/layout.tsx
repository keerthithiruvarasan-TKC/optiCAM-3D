import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'OptiCAM 3D | 17-4 PH H900 Next-Gen Web CAM & Least-Cost Optimizer',
  description:
    '3D Web CAM machining time, spindle power/torque, STEP tool importer, and least-cost new-age milling cycle optimizer hosted on Vercel Serverless.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-slate-950 text-slate-100 antialiased selection:bg-cyan-500/30 selection:text-cyan-100">
        {children}
      </body>
    </html>
  );
}
