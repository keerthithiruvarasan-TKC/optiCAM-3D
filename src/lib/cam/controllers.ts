import {
  ClampingZone,
  ControllerFamily,
  ControllerSpec,
  MachineSpec,
  MachiningCycle,
  MaterialSpec,
  SetupSummary,
  StockDimensions,
  ToolDefinition,
} from './types';

export const CONTROLLERS: ControllerSpec[] = [
  {
    id: 'siemens_840d',
    name: 'Siemens SINUMERIK 840D sl / ONE',
    vendor: 'Siemens',
    fileExtension: 'mpf',
    lookAheadCorneringFactor: 0.91,
    hsmSmoothingCode: 'CYCLE832(0.010, 112001) ; Advanced Surface HSM',
    cannedCyclesSummary: [
      'CYCLE61 (Face Milling)',
      'POCKET3 / POCKET4 (Rect/Circ Pocket)',
      'CYCLE83 (Deep Peck Drill)',
      'CYCLE84 (Rigid Tapping)',
      'CYCLE85 (Precision Reaming)',
      'CYCLE90 (Helical Thread Milling)',
      'CYCLE832 (High-Speed Dynamic Smoothing)',
    ],
    description:
      'Standard controller on SW Twin-Spindle & European 4/5-axis HMCs. Advanced Surface look-ahead cuts high-density trochoidal cornering decel by ~9%.',
  },
  {
    id: 'fanuc_31i',
    name: 'FANUC 31i-B5 / 0i-MF Plus',
    vendor: 'FANUC',
    fileExtension: 'nc',
    lookAheadCorneringFactor: 0.94,
    hsmSmoothingCode: 'G05.1 Q1 R5 (AICC-II High-Speed Nano Smoothing)',
    cannedCyclesSummary: [
      'G05.1 Q1 (AI Contour Control II)',
      'G73 (High-Speed Chip-Break Drill)',
      'G83 (Deep Hole Peck Drill)',
      'G84 / M29 (Rigid Tapping)',
      'G85 (Reaming / Boring)',
      'G02/G03 Z-Helical Interpolation',
    ],
    description:
      'Industry-wide global standard ISO G-code controller with AI Contour Control II (200–1000 block look-ahead).',
  },
  {
    id: 'heidenhain_tnc640',
    name: 'HEIDENHAIN TNC 640 / TNC7 (Klartext)',
    vendor: 'HEIDENHAIN',
    fileExtension: 'h',
    lookAheadCorneringFactor: 0.90,
    hsmSmoothingCode: 'CYCL DEF 32.0 TOLERANCE / T0.01 HSC-MODE:1',
    cannedCyclesSummary: [
      'CYCL DEF 232 (Face Milling)',
      'CYCL DEF 251 (Rectangular Pocket)',
      'CYCL DEF 252 (Circular Pocket)',
      'CYCL DEF 200 / 205 (Universal Deep Drilling)',
      'CYCL DEF 207 (Rigid Tapping)',
      'CYCL DEF 262 (Thread Milling)',
    ],
    description:
      'Conversational Klartext controller prized in precision medical, mold/die, and 5-axis aerospace machining.',
  },
  {
    id: 'haas_ngc',
    name: 'Haas NGC (Next Generation Control)',
    vendor: 'Haas Automation',
    fileExtension: 'nc',
    lookAheadCorneringFactor: 0.97,
    hsmSmoothingCode: 'G187 P2 E0.010 (Medium-Finish Corner Rounding)',
    cannedCyclesSummary: [
      'G187 (Accuracy / Smoothness Control)',
      'G150 (General Pocket Milling)',
      'G12 / G13 (Circular Pocket / Bore)',
      'G73 / G83 (Chip-Break / Peck Drill)',
      'G84 (Rigid Tapping)',
    ],
    description:
      'Job-shop friendly ISO G-code with G150 pocketing, G13 circular bore interpolation, and G187 dynamic accuracy.',
  },
  {
    id: 'mazak_smooth',
    name: 'Mazak MAZATROL SmoothG / SmoothAi (EIA)',
    vendor: 'Yamazaki Mazak',
    fileExtension: 'eia',
    lookAheadCorneringFactor: 0.92,
    hsmSmoothingCode: 'G05 P10000 / G61.1 (Smooth High-Speed Control)',
    cannedCyclesSummary: [
      'G05 P10000 (High-Speed Super-NURBS)',
      'G73 / G83 (High-Speed / Deep Peck)',
      'G84.2 (Synchronized Rigid Tap)',
      'G85 (Ream Cycle)',
      'Tornado Helical Bore / Thread Mill',
    ],
    description:
      'High-speed EIA/ISO mode with Smooth Corner Control and thermal shield compensation.',
  },
  {
    id: 'mitsubishi_m80',
    name: 'Mitsubishi M80 / M800 SSS',
    vendor: 'Mitsubishi Electric',
    fileExtension: 'nc',
    lookAheadCorneringFactor: 0.93,
    hsmSmoothingCode: 'G05 P10000 / G08 P1 (SSS-4G Super Smooth Surface)',
    cannedCyclesSummary: [
      'G08 P1 (Super Smooth Surface 4G)',
      'G73 / G83 (Step / Deep Drill)',
      'G84 (Rigid Tap)',
      'G85 (Reaming)',
      'G02.3 / G03.3 Helical / Spiral',
    ],
    description:
      'High-speed Asian VMC/HMC standard featuring 4th-gen Super Smooth Surface (SSS) trajectory control.',
  },
];

export function getControllerById(id?: ControllerFamily): ControllerSpec {
  return CONTROLLERS.find((c) => c.id === id) ?? CONTROLLERS[0];
}

export function getControllerNativeCycleLabel(
  controllerId: ControllerFamily,
  cycle: MachiningCycle
): string {
  if (controllerId === 'siemens_840d') {
    const map: Partial<Record<MachiningCycle, string>> = {
      face_mill_zig: 'CYCLE61',
      high_feed: 'CYCLE832 + HFM',
      trochoidal_hem: 'CYCLE832 Dynamic',
      adaptive_clearing: 'CYCLE832 Adaptive',
      conventional_pocket: 'POCKET3',
      circular_bore_mill: 'POCKET4',
      peck_drill: 'CYCLE83 (Full Retract)',
      chipbreak_drill: 'CYCLE83 (Chip-Break)',
      ream: 'CYCLE85',
      rigid_tap: 'CYCLE84',
      helical_threadmill: 'CYCLE90',
    };
    return map[cycle] ?? 'G1 HSM';
  }

  if (controllerId === 'heidenhain_tnc640') {
    const map: Partial<Record<MachiningCycle, string>> = {
      face_mill_zig: 'CYCL DEF 232',
      high_feed: 'CYCL DEF 32 HFM',
      trochoidal_hem: 'CYCL DEF 32 OCM/HEM',
      adaptive_clearing: 'CYCL DEF 32 Adaptive',
      conventional_pocket: 'CYCL DEF 251',
      circular_bore_mill: 'CYCL DEF 252',
      peck_drill: 'CYCL DEF 205',
      chipbreak_drill: 'CYCL DEF 200',
      ream: 'CYCL DEF 201',
      rigid_tap: 'CYCL DEF 207',
      helical_threadmill: 'CYCL DEF 262',
    };
    return map[cycle] ?? 'L R0 F...';
  }

  if (controllerId === 'haas_ngc') {
    const map: Partial<Record<MachiningCycle, string>> = {
      face_mill_zig: 'G187 P1 Face',
      conventional_pocket: 'G150 Pocket',
      circular_bore_mill: 'G13 Circular',
      peck_drill: 'G83 Peck',
      chipbreak_drill: 'G73 Fast Peck',
      ream: 'G85 Ream',
      rigid_tap: 'G84 Tap',
      helical_threadmill: 'G03 Z-Helix',
    };
    return map[cycle] ?? 'G187 HSM';
  }

  // FANUC / Mazak / Mitsubishi ISO standard codes
  const map: Partial<Record<MachiningCycle, string>> = {
    face_mill_zig: 'G01 Roll-In Face',
    high_feed: 'G05.1 HFM',
    trochoidal_hem: 'G05.1 Trochoidal',
    adaptive_clearing: 'G05.1 Adaptive',
    conventional_pocket: 'Subprogram Pocket',
    circular_bore_mill: 'G02/G03 Helical Bore',
    plunge_roughing: 'G73/G01 Z-Plunge',
    peck_drill: 'G83 Deep Peck',
    chipbreak_drill: 'G73 Chip-Break',
    ream: 'G85 Bore/Ream',
    rigid_tap: 'M29 G84 Rigid Tap',
    helical_threadmill: 'G03 Helical Thread',
  };
  return map[cycle] ?? 'G01 Contour';
}

/**
 * Generates authentic, controller-specific NC post-processor output
 * (Siemens 840D MPF, Heidenhain TNC 640 Klartext, Fanuc 31i, Haas NGC, Mazak Smooth, Mitsubishi M80)
 * complete with stock definition, clamping keep-out header, canned cycles, and HSM smoothing codes.
 */
export function generateControllerNcProgram(params: {
  controllerId: ControllerFamily;
  partNumber: string;
  material: MaterialSpec;
  machine: MachineSpec;
  stock: StockDimensions;
  clampingZones?: ClampingZone[];
  summary: SetupSummary;
  tools: ToolDefinition[];
}): string {
  const {
    controllerId,
    partNumber,
    material,
    machine,
    stock,
    clampingZones = [],
    summary,
    tools,
  } = params;
  const ctrl = getControllerById(controllerId);
  const toolMap = new Map(tools.map((t) => [t.id, t]));
  const activeClamps = clampingZones.filter((c) => c.enabled);

  // ==================== HEIDENHAIN TNC 640 KLARTEXT ====================
  if (controllerId === 'heidenhain_tnc640') {
    const lines: string[] = [
      `0 BEGIN PGM ${partNumber.replace(/[^A-Z0-9_-]/gi, '_')} MM`,
      `1 ; CONTROLLER: ${ctrl.name}`,
      `2 ; MATERIAL: ${material.name} (${material.hardnessHRC} HRC | kc1.1=${material.kc1_1})`,
      `3 ; STOCK FORM: ${(stock.form ?? 'rectangular_block').toUpperCase()} (${stock.lengthX} x ${stock.widthY} x ${stock.thicknessZ} MM)`,
      `4 ; ACTIVE CLAMPS: ${activeClamps.length} ZONE(S) | CYCLE/PART: ${summary.effectivePartCycleTimeSec.toFixed(1)}S`,
      `5 BLK FORM 0.1 Z X-${(stock.lengthX / 2).toFixed(2)} Y-${(stock.widthY / 2).toFixed(2)} Z-${stock.thicknessZ.toFixed(2)}`,
      `6 BLK FORM 0.2 X+${(stock.lengthX / 2).toFixed(2)} Y+${(stock.widthY / 2).toFixed(2)} Z+0.00`,
    ];
    let ln = 7;
    let lastToolId: string | null = null;

    for (const op of summary.operations) {
      const tool = toolMap.get(op.toolId);
      const tNo = tool?.toolNumber.replace(/[^0-9]/g, '') || '1';
      lines.push(`${ln++} ; --- ${op.opSeq}: ${op.areaName} [${op.cycle.toUpperCase()}] ---`);
      if (op.toolId !== lastToolId) {
        lines.push(`${ln++} TOOL CALL ${tNo} Z S${op.rpm} F${op.feedMmMin} ; ${op.toolName}`);
        lines.push(`${ln++} L Z+50.0 R0 FMAX M13`);
        lines.push(`${ln++} ${ctrl.hsmSmoothingCode}`);
        lastToolId = op.toolId;
      }

      if (op.cycle === 'peck_drill' || op.cycle === 'chipbreak_drill') {
        lines.push(`${ln++} CYCL DEF 200 DRILLING ~`);
        lines.push(`    Q200=+2.0 ;SET-UP CLEARANCE ~`);
        lines.push(`    Q201=-12.0 ;DEPTH ~`);
        lines.push(`    Q206=${op.feedMmMin} ;FEED RATE FOR PLUNGING ~`);
        lines.push(`    Q202=${op.cycle === 'chipbreak_drill' ? 3.5 : 2.0} ;PLUNGING DEPTH`);
      } else if (op.cycle === 'helical_threadmill') {
        lines.push(`${ln++} CYCL DEF 262 THREAD MILLING ~`);
        lines.push(`    Q335=${(tool?.diameterMm ?? 5).toFixed(2)} ;NOMINAL DIAMETER ~`);
        lines.push(`    Q239=+0.75 ;PITCH ~`);
        lines.push(`    Q201=-8.0 ;THREAD DEPTH ~`);
        lines.push(`    Q207=${op.feedMmMin} ;FEED RATE FOR MILLING`);
      } else if (op.cycle === 'conventional_pocket') {
        lines.push(`${ln++} CYCL DEF 251 RECTANGULAR POCKET ~`);
        lines.push(`    Q215=0 ;MACHINING OPERATION ~`);
        lines.push(`    Q207=${op.feedMmMin} ;FEED RATE FOR MILLING`);
      }

      let count = 0;
      for (const seg of op.segments) {
        for (const [x, y, z] of seg.points) {
          if (count++ > 18) break;
          const feed = seg.type === 'rapid' ? 'FMAX' : `F${Math.round(seg.feedMmMin)}`;
          lines.push(
            `${ln++} L X${x >= 0 ? '+' : ''}${x.toFixed(3)} Y${y >= 0 ? '+' : ''}${y.toFixed(3)} Z${z >= 0 ? '+' : ''}${z.toFixed(3)} R0 ${feed}`
          );
        }
        if (count > 18) break;
      }
      lines.push(`${ln++} L Z+25.0 R0 FMAX`);
    }
    lines.push(`${ln++} M09`);
    lines.push(`${ln++} L Z+120.0 R0 FMAX M30`);
    lines.push(`${ln} END PGM ${partNumber.replace(/[^A-Z0-9_-]/gi, '_')} MM`);
    return lines.join('\n');
  }

  // ==================== SIEMENS SINUMERIK 840D / ONE ====================
  if (controllerId === 'siemens_840d') {
    const lines: string[] = [
      `; %_N_${partNumber.replace(/[^A-Z0-9_]/gi, '_')}_MPF`,
      `; CONTROLLER: ${ctrl.name}`,
      `; MACHINE: ${machine.name} (${machine.spindleCount}x SPINDLE)`,
      `; MATERIAL: ${material.name} | STOCK: ${(stock.form ?? 'rectangular_block').toUpperCase()} ${stock.lengthX}x${stock.widthY}x${stock.thicknessZ}`,
      `; CLAMPING ZONES: ${activeClamps.map((c) => `${c.name}(${c.clampType})`).join(', ') || 'Standard Fixture'}`,
      `; EST CYCLE/PART: ${summary.effectivePartCycleTimeSec.toFixed(1)}s | PEAK: ${summary.peakPowerKw}kW / ${summary.peakTorqueNm}Nm`,
      `WORKPIECE(,,,"BOX",112,0,-${stock.thicknessZ.toFixed(2)},-80,-${(stock.lengthX / 2).toFixed(1)},-${(stock.widthY / 2).toFixed(1)},${(stock.lengthX / 2).toFixed(1)},${(stock.widthY / 2).toFixed(1)})`,
      'G90 G94 G17 G40 G64',
      'G710 ; METRIC MM',
      'G54',
      '',
    ];
    let lastToolId: string | null = null;
    for (const op of summary.operations) {
      const tool = toolMap.get(op.toolId);
      const tIdent = (tool?.name ?? op.toolName).slice(0, 24);
      lines.push(`; === ${op.opSeq}: ${op.areaName} | ${getControllerNativeCycleLabel(controllerId, op.cycle)} ===`);
      if (op.toolId !== lastToolId) {
        lines.push(`T="${tIdent}" D1`);
        lines.push('M06');
        lines.push(ctrl.hsmSmoothingCode);
        lines.push(`S${op.rpm} M03 M08`);
        lastToolId = op.toolId;
      } else {
        lines.push(`S${op.rpm} M03`);
      }

      if (op.cycle === 'peck_drill' || op.cycle === 'chipbreak_drill') {
        const mode = op.cycle === 'chipbreak_drill' ? 0 : 1;
        lines.push(`MCALL CYCLE83(5.0, 0.0, 2.0, -12.0, , -2.5, , 1.0, , , 1.0, ${mode}, 1, 2.5, 0.5, 0, 0)`);
      } else if (op.cycle === 'ream') {
        lines.push(`MCALL CYCLE85(5.0, 0.0, 2.0, -12.0, , 0.2, ${op.feedMmMin}, ${Math.round(op.feedMmMin * 1.4)})`);
      } else if (op.cycle === 'rigid_tap') {
        lines.push(`MCALL CYCLE84(5.0, 0.0, 2.0, -10.0, , 0.2, 3, , 0.75, 0, ${op.rpm}, ${op.rpm})`);
      } else if (op.cycle === 'helical_threadmill') {
        lines.push(`CYCLE90(5.0, 0.0, 2.0, -8.0, 6.0, 5.2, 0.75, ${op.feedMmMin}, 3, 0, 0)`);
      }

      let count = 0;
      for (const seg of op.segments) {
        for (const [x, y, z] of seg.points) {
          if (count++ > 22) break;
          const cmd = seg.type === 'rapid' ? 'G00' : 'G01';
          const f = seg.type === 'rapid' ? '' : ` F${Math.round(seg.feedMmMin)}`;
          lines.push(`${cmd} X${x.toFixed(3)} Y${y.toFixed(3)} Z${z.toFixed(3)}${f}`);
        }
        if (count > 22) break;
      }
      if (op.cycle === 'peck_drill' || op.cycle === 'chipbreak_drill' || op.cycle === 'ream' || op.cycle === 'rigid_tap') {
        lines.push('MCALL');
      }
      lines.push('G00 Z30.000');
      lines.push('');
    }
    lines.push('CYCLE832() ; RESET HSM');
    lines.push('M09');
    lines.push('M05');
    lines.push('SUPA G00 Z0 D0');
    lines.push('M30');
    return lines.join('\n');
  }

  // ==================== FANUC / HAAS / MAZAK / MITSUBISHI ISO G-CODE ====================
  const lines: string[] = [
    '%',
    `O0184 (${partNumber.toUpperCase()} - ${ctrl.name.toUpperCase()})`,
    `(MATERIAL: ${material.name.toUpperCase()} | MACHINE: ${machine.name.toUpperCase()})`,
    `(STOCK: ${(stock.form ?? 'rectangular_block').toUpperCase()} ${stock.lengthX}X${stock.widthY}X${stock.thicknessZ}MM | COND: ${(stock.inputCondition ?? 'annealed_cold_drawn').toUpperCase()})`,
    `(CLAMPS: ${activeClamps.length} ACTIVE | EST CYCLE/PART: ${summary.effectivePartCycleTimeSec.toFixed(1)}S | COST: INR ${summary.totalCostPerPartINR.toFixed(2)})`,
    'G90 G94 G17 G40 G49 G80',
    'G21 (METRIC MM)',
    '',
  ];

  let lastToolId: string | null = null;
  let blockNo = 10;

  for (const op of summary.operations) {
    const tool = toolMap.get(op.toolId);
    const tNum = (tool?.toolNumber?.replace(/[^0-9]/g, '') || '1').padStart(2, '0');
    lines.push(
      `(--- ${op.opSeq}: ${op.areaName} | ${getControllerNativeCycleLabel(controllerId, op.cycle)} ---)`
    );

    if (op.toolId !== lastToolId) {
      lines.push(`N${blockNo} T${tNum} M06 (${op.toolName})`);
      blockNo += 10;
      lines.push(`N${blockNo} G54 G90 S${op.rpm} M03`);
      blockNo += 10;
      lines.push(`N${blockNo} G43 H${tNum} Z50.000 M08`);
      blockNo += 10;
      lines.push(`N${blockNo} ${ctrl.hsmSmoothingCode}`);
      blockNo += 10;
      lastToolId = op.toolId;
    } else {
      lines.push(`N${blockNo} S${op.rpm} M03`);
      blockNo += 10;
    }

    // Emit canned cycle line if hole-making
    const firstPt = op.segments[0]?.points[0] ?? [0, 0, -10];
    if (op.cycle === 'chipbreak_drill') {
      lines.push(
        `N${blockNo} G98 G73 X${firstPt[0].toFixed(3)} Y${firstPt[1].toFixed(3)} Z-12.000 R2.0 Q2.5 F${op.feedMmMin}`
      );
      blockNo += 10;
      lines.push(`N${blockNo} G80`);
      blockNo += 10;
    } else if (op.cycle === 'peck_drill') {
      lines.push(
        `N${blockNo} G98 G83 X${firstPt[0].toFixed(3)} Y${firstPt[1].toFixed(3)} Z-12.000 R2.0 Q2.0 F${op.feedMmMin}`
      );
      blockNo += 10;
      lines.push(`N${blockNo} G80`);
      blockNo += 10;
    } else if (op.cycle === 'ream') {
      lines.push(
        `N${blockNo} G98 G85 X${firstPt[0].toFixed(3)} Y${firstPt[1].toFixed(3)} Z-12.000 R2.0 F${op.feedMmMin}`
      );
      blockNo += 10;
      lines.push(`N${blockNo} G80`);
      blockNo += 10;
    } else if (op.cycle === 'rigid_tap') {
      lines.push(`N${blockNo} M29 S${op.rpm}`);
      blockNo += 10;
      lines.push(
        `N${blockNo} G98 G84 X${firstPt[0].toFixed(3)} Y${firstPt[1].toFixed(3)} Z-10.000 R2.0 F${op.feedMmMin}`
      );
      blockNo += 10;
      lines.push(`N${blockNo} G80`);
      blockNo += 10;
    } else {
      let emitted = 0;
      for (const seg of op.segments) {
        for (const [x, y, z] of seg.points) {
          if (emitted++ > 24) break;
          const cmd = seg.type === 'rapid' ? 'G00' : 'G01';
          const f = seg.type === 'rapid' ? '' : ` F${Math.round(seg.feedMmMin)}`;
          lines.push(`N${blockNo} ${cmd} X${x.toFixed(3)} Y${y.toFixed(3)} Z${z.toFixed(3)}${f}`);
          blockNo += 10;
        }
        if (emitted > 24) {
          lines.push(`( ... ${op.segments.length} SEGMENTS IN FULL PATH ... )`);
          break;
        }
      }
    }

    lines.push(`N${blockNo} G00 Z25.000`);
    blockNo += 10;
    lines.push('');
  }

  if (controllerId === 'fanuc_31i') {
    lines.push(`N${blockNo} G05.1 Q0`);
    blockNo += 10;
  }
  lines.push(`N${blockNo} M09`);
  lines.push(`N${blockNo + 10} M05`);
  lines.push(`N${blockNo + 20} G91 G28 Z0.`);
  lines.push(`N${blockNo + 30} M30`);
  lines.push('%');
  return lines.join('\n');
}
