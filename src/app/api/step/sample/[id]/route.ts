import { NextRequest, NextResponse } from 'next/server';
import { INDOMIM_TOOLS } from '@/lib/cam/indomimProject';
import { generateToolStepContent } from '@/lib/cam/stepGenerator';

export const runtime = 'nodejs';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const tool = INDOMIM_TOOLS.find((t) => t.id === id) ?? INDOMIM_TOOLS[0];
  const stepText = generateToolStepContent(tool);
  const safeFileName = tool.name.replace(/[^a-zA-Z0-9._-]+/g, '_') + '.step';

  return new NextResponse(stepText, {
    status: 200,
    headers: {
      'Content-Type': 'application/step; charset=utf-8',
      'Content-Disposition': `attachment; filename="${safeFileName}"`,
      'X-Tool-Id': tool.id,
      'X-Tool-Diameter': String(tool.diameterMm),
    },
  });
}
