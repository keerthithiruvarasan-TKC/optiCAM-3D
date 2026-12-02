import { NextRequest, NextResponse } from 'next/server';
import { MeshProfileBin, parseStepTool } from '@/lib/cam/stepParser';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      fileName?: string;
      stepContent?: string;
      headerText?: string;
      meshProfileBins?: MeshProfileBin[];
      boundingBox?: {
        min: [number, number, number];
        max: [number, number, number];
      };
    };

    if (!body.fileName) {
      return NextResponse.json(
        { error: 'fileName is required' },
        { status: 400 }
      );
    }

    if (!body.stepContent && (!body.meshProfileBins || body.meshProfileBins.length === 0)) {
      return NextResponse.json(
        { error: 'Provide either stepContent or meshProfileBins from client STEP reader' },
        { status: 400 }
      );
    }

    const result = parseStepTool({
      fileName: body.fileName,
      stepContent: body.stepContent,
      headerText: body.headerText,
      meshProfileBins: body.meshProfileBins,
      boundingBox: body.boundingBox,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to parse STEP file' },
      { status: 500 }
    );
  }
}
