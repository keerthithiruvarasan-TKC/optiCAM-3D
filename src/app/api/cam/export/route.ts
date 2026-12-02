import { NextRequest, NextResponse } from 'next/server';
import { generateGCodeProgram } from '@/lib/cam/gcodeGenerator';
import { getMaterialById } from '@/lib/cam/materials';
import { evaluateSetup } from '@/lib/cam/physicsEngine';
import {
  EconomicsConfig,
  MachineSpec,
  MachiningArea,
  OperationSeq,
  ToolDefinition,
} from '@/lib/cam/types';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      format: 'csv' | 'gcode' | 'json';
      partNumber?: string;
      materialId: string;
      machine: MachineSpec;
      tools: ToolDefinition[];
      areas: MachiningArea[];
      economics: EconomicsConfig;
      activeOp?: OperationSeq | 'ALL';
    };

    const material = getMaterialById(body.materialId || '17-4ph-h900');
    const summary = evaluateSetup(
      body.areas,
      body.tools,
      material,
      body.machine,
      body.economics,
      body.activeOp ?? 'ALL'
    );

    if (body.format === 'gcode') {
      const gcode = generateGCodeProgram(
        body.partNumber || 'INTMZZ0184',
        material,
        body.machine,
        summary,
        body.tools
      );
      return NextResponse.json({ format: 'gcode', content: gcode });
    }

    if (body.format === 'csv') {
      const header = [
        'OP',
        'Operation Name',
        'Tool',
        'Cycle',
        'RPM',
        'Vc (m/min)',
        'Feed (mm/min)',
        'MRR (cm3/min)',
        'Motor Power (kW)',
        'Power %',
        'Torque (Nm)',
        'Torque %',
        'Deflection (um)',
        'Ra (um)',
        'Tool Life (min)',
        'Op Time (s)',
        'Cost (INR)',
        'Status',
      ].join(',');

      const rows = summary.operations.map((o) =>
        [
          o.opSeq,
          `"${o.areaName.replace(/"/g, '""')}"`,
          `"${o.toolName.replace(/"/g, '""')}"`,
          o.cycle,
          o.rpm,
          o.effectiveVc,
          o.feedMmMin,
          o.mrrCm3Min,
          o.motorPowerKw,
          o.spindlePowerPct,
          o.torqueNm,
          o.spindleTorquePct,
          o.deflectionUm,
          o.predictedRaUm,
          o.taylorToolLifeMin,
          o.totalOpTimeSec,
          o.costTotalINR,
          o.status,
        ].join(',')
      );

      rows.push('');
      rows.push(
        `SUMMARY,,Effective Part Cycle (s): ${summary.effectivePartCycleTimeSec},Parts/Hr: ${summary.partsPerHour},Peak Power (kW): ${summary.peakPowerKw},Peak Torque (Nm): ${summary.peakTorqueNm},Total Cost/Part (INR): ${summary.totalCostPerPartINR},Total Cost/Part (USD): ${summary.totalCostPerPartUSD}`
      );

      return NextResponse.json({
        format: 'csv',
        content: [header, ...rows].join('\n'),
      });
    }

    return NextResponse.json({
      format: 'json',
      content: JSON.stringify({ material, summary }, null, 2),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Export error' },
      { status: 500 }
    );
  }
}
