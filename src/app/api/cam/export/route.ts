import { NextRequest, NextResponse } from 'next/server';
import { getControllerById } from '@/lib/cam/controllers';
import { generateGCodeProgram } from '@/lib/cam/gcodeGenerator';
import { getMaterialById } from '@/lib/cam/materials';
import { evaluateSetup } from '@/lib/cam/physicsEngine';
import {
  ClampingZone,
  ControllerFamily,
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
      format: 'csv' | 'gcode' | 'json';
      controllerId?: ControllerFamily;
      partNumber?: string;
      materialId: string;
      machine: MachineSpec;
      stock?: StockDimensions;
      clampingZones?: ClampingZone[];
      tools: ToolDefinition[];
      areas: MachiningArea[];
      economics: EconomicsConfig;
      activeOp?: OperationSeq | 'ALL';
    };

    const material = getMaterialById(body.materialId || '17-4ph-h900');
    const controllerId =
      body.controllerId ?? body.economics?.controllerId ?? 'siemens_840d';
    const controller = getControllerById(controllerId);
    const effectiveEconomics: EconomicsConfig = {
      ...body.economics,
      controllerId,
    };

    const summary = evaluateSetup(
      body.areas,
      body.tools,
      material,
      body.machine,
      effectiveEconomics,
      body.activeOp ?? 'ALL',
      {
        stock: body.stock,
        clampingZones: body.clampingZones,
      }
    );

    if (body.format === 'gcode') {
      const gcode = generateGCodeProgram(
        body.partNumber || 'INTMZZ0184',
        material,
        body.machine,
        summary,
        body.tools,
        {
          controllerId,
          stock: body.stock,
          clampingZones: body.clampingZones,
        }
      );
      return NextResponse.json({
        format: 'gcode',
        fileExtension: controller.fileExtension,
        controllerName: controller.name,
        content: gcode,
      });
    }

    if (body.format === 'csv') {
      const header = [
        'OP',
        'Operation Name',
        'Tool',
        'Cycle',
        'Controller Cycle',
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
        'Clamp Collision',
        'Status',
      ].join(',');

      const rows = summary.operations.map((o) =>
        [
          o.opSeq,
          `"${o.areaName.replace(/"/g, '""')}"`,
          `"${o.toolName.replace(/"/g, '""')}"`,
          o.cycle,
          `"${(o.controllerCycleCode ?? '').replace(/"/g, '""')}"`,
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
          o.clampCollision ? 'YES' : 'NO',
          o.status,
        ].join(',')
      );

      rows.push('');
      rows.push(
        `SUMMARY,,Controller: ${controller.name},Effective Part Cycle (s): ${summary.effectivePartCycleTimeSec},Parts/Hr: ${summary.partsPerHour},Peak Power (kW): ${summary.peakPowerKw},Peak Torque (Nm): ${summary.peakTorqueNm},Total Cost/Part (INR): ${summary.totalCostPerPartINR},Total Cost/Part (USD): ${summary.totalCostPerPartUSD}`
      );

      return NextResponse.json({
        format: 'csv',
        fileExtension: 'csv',
        content: [header, ...rows].join('\n'),
      });
    }

    return NextResponse.json({
      format: 'json',
      fileExtension: 'json',
      content: JSON.stringify({ controller, material, summary }, null, 2),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Export error' },
      { status: 500 }
    );
  }
}
