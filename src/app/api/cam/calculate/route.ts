import { NextRequest, NextResponse } from 'next/server';
import { getMaterialById } from '@/lib/cam/materials';
import { evaluateSetup } from '@/lib/cam/physicsEngine';
import {
  ClampingZone,
  EconomicsConfig,
  MachineSpec,
  MachiningArea,
  OperationSeq,
  StockDimensions,
  ToolDefinition,
} from '@/lib/cam/types';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      materialId: string;
      machine: MachineSpec;
      stock?: StockDimensions;
      clampingZones?: ClampingZone[];
      tools: ToolDefinition[];
      areas: MachiningArea[];
      economics: EconomicsConfig;
      activeOp?: OperationSeq | 'ALL';
    };

    if (!body.machine || !Array.isArray(body.tools) || !Array.isArray(body.areas)) {
      return NextResponse.json(
        { error: 'Invalid payload: machine, tools, and areas are required' },
        { status: 400 }
      );
    }

    const material = getMaterialById(body.materialId || '17-4ph-h900');
    const summary = evaluateSetup(
      body.areas,
      body.tools,
      material,
      body.machine,
      body.economics,
      body.activeOp ?? 'ALL',
      {
        stock: body.stock,
        clampingZones: body.clampingZones,
      }
    );

    return NextResponse.json({ summary, material });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'CAM calculation error' },
      { status: 500 }
    );
  }
}
