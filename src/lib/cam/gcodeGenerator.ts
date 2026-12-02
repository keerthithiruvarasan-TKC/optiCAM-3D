import { MachineSpec, MaterialSpec, SetupSummary, ToolDefinition } from './types';

export function generateGCodeProgram(
  partNumber: string,
  material: MaterialSpec,
  machine: MachineSpec,
  summary: SetupSummary,
  tools: ToolDefinition[]
): string {
  const toolMap = new Map(tools.map((t) => [t.id, t]));
  const lines: string[] = [
    '%',
    `O0184 (${partNumber} - ${material.name.toUpperCase()})`,
    `(MACHINE: ${machine.name} | SPINDLES: ${machine.spindleCount})`,
    `(EST. CYCLE TIME: ${summary.totalMachineCycleTimeSec.toFixed(1)}s MACH / ${summary.effectivePartCycleTimeSec.toFixed(1)}s PER PART)`,
    `(PEAK POWER: ${summary.peakPowerKw.toFixed(2)} KW | PEAK TORQUE: ${summary.peakTorqueNm.toFixed(2)} NM)`,
    'G90 G94 G17 G40 G49 G80',
    'G21 (METRIC MM)',
    '',
  ];

  let lastToolId: string | null = null;
  let blockNo = 10;

  for (const op of summary.operations) {
    const tool = toolMap.get(op.toolId);
    const tNum = tool?.toolNumber?.replace(/[^0-9]/g, '') || '1';
    lines.push(`(--- ${op.opSeq}: ${op.areaName} | CYCLE: ${op.cycle.toUpperCase()} ---)`);

    if (op.toolId !== lastToolId) {
      lines.push(`N${blockNo} T${tNum.padStart(2, '0')} M06 (${op.toolName})`);
      blockNo += 10;
      lines.push(`N${blockNo} G54 S${op.rpm} M03`);
      blockNo += 10;
      lines.push(`N${blockNo} M08 (THROUGH-SPINDLE / FLOOD COOLANT)`);
      blockNo += 10;
      lastToolId = op.toolId;
    } else {
      lines.push(`N${blockNo} S${op.rpm} M03`);
      blockNo += 10;
    }

    // Emit capped representative moves so G-code preview remains fast & readable
    let emitted = 0;
    for (const seg of op.segments) {
      for (let i = 0; i < seg.points.length; i++) {
        if (emitted > 35) break;
        const [x, y, z] = seg.points[i];
        const cmd = seg.type === 'rapid' ? 'G00' : 'G01';
        const feedStr = seg.type === 'rapid' ? '' : ` F${Math.round(seg.feedMmMin)}`;
        lines.push(
          `N${blockNo} ${cmd} X${x.toFixed(3)} Y${y.toFixed(3)} Z${z.toFixed(3)}${feedStr}`
        );
        blockNo += 10;
        emitted++;
      }
      if (emitted > 35) {
        lines.push(`( ... ${op.segments.length} SEGMENTS TRUNCATED IN PREVIEW ... )`);
        break;
      }
    }
    lines.push(`N${blockNo} G00 Z25.000`);
    blockNo += 10;
    lines.push('');
  }

  lines.push(`N${blockNo} M09`);
  lines.push(`N${blockNo + 10} M05`);
  lines.push(`N${blockNo + 20} G91 G28 Z0.`);
  lines.push(`N${blockNo + 30} M30`);
  lines.push('%');
  return lines.join('\n');
}
