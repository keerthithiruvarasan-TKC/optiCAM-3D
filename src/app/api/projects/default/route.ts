import { NextResponse } from 'next/server';
import { MACHINE_PRESETS } from '@/lib/cam/machines';
import { MATERIALS } from '@/lib/cam/materials';
import { createUniversalBlankProject } from '@/lib/cam/universalProject';

export const runtime = 'nodejs';

export async function GET() {
  const project = createUniversalBlankProject();
  return NextResponse.json({
    project,
    materials: MATERIALS,
    machines: MACHINE_PRESETS,
  });
}
