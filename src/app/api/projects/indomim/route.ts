import { NextResponse } from 'next/server';
import { createInitialIndomimProject } from '@/lib/cam/indomimProject';
import { MACHINE_PRESETS } from '@/lib/cam/machines';
import { MATERIALS } from '@/lib/cam/materials';
import { evaluateSetup } from '@/lib/cam/physicsEngine';

export const runtime = 'nodejs';

export async function GET() {
  const project = createInitialIndomimProject();
  const material = MATERIALS[0];
  const initialSummary = evaluateSetup(
    project.areas,
    project.tools,
    material,
    project.machine,
    project.economics,
    'OP30'
  );

  return NextResponse.json({
    project,
    materials: MATERIALS,
    machines: MACHINE_PRESETS,
    initialSummary,
  });
}
