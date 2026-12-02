import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'OptiCAM 3D Serverless CAM Engine',
    runtime: 'nodejs',
    vercelReady: true,
    timestamp: new Date().toISOString(),
  });
}
