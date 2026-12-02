import { MachineSpec, PowerCurvePoint } from './types';

function buildPowerCurve(
  maxRPM: number,
  cornerRPM: number,
  ratedPowerKwS1: number,
  peakPowerKwS6: number,
  maxTorqueNmS1: number,
  maxTorqueNmS6: number
): PowerCurvePoint[] {
  const rpms = Array.from(
    new Set([
      250,
      500,
      1000,
      Math.round(cornerRPM * 0.6),
      cornerRPM,
      Math.round(cornerRPM * 1.4),
      Math.round(maxRPM * 0.35),
      Math.round(maxRPM * 0.55),
      Math.round(maxRPM * 0.75),
      Math.round(maxRPM * 0.9),
      maxRPM,
    ])
  )
    .filter((r) => r > 0 && r <= maxRPM)
    .sort((a, b) => a - b);

  return rpms.map((rpm) => {
    const limits = computeSpindleLimits(
      rpm,
      maxRPM,
      cornerRPM,
      ratedPowerKwS1,
      peakPowerKwS6,
      maxTorqueNmS1,
      maxTorqueNmS6
    );
    return { rpm, ...limits };
  });
}

export function computeSpindleLimits(
  rpm: number,
  maxRPM: number,
  cornerRPM: number,
  ratedPowerKwS1: number,
  peakPowerKwS6: number,
  maxTorqueNmS1: number,
  maxTorqueNmS6: number
): {
  powerS1Kw: number;
  powerS6Kw: number;
  torqueS1Nm: number;
  torqueS6Nm: number;
} {
  const clampedRpm = Math.max(100, Math.min(rpm, maxRPM));
  // Field-weakening slight taper above 82% of maxRPM
  const highRpmTaper =
    clampedRpm > maxRPM * 0.82
      ? Math.max(0.72, 1 - ((clampedRpm - maxRPM * 0.82) / (maxRPM * 0.18)) * 0.22)
      : 1.0;

  if (clampedRpm <= cornerRPM) {
    const torqueS1Nm = maxTorqueNmS1;
    const torqueS6Nm = maxTorqueNmS6;
    const powerS1Kw = Math.min(ratedPowerKwS1, (torqueS1Nm * clampedRpm) / 9550);
    const powerS6Kw = Math.min(peakPowerKwS6, (torqueS6Nm * clampedRpm) / 9550);
    return {
      powerS1Kw: Number(powerS1Kw.toFixed(2)),
      powerS6Kw: Number(powerS6Kw.toFixed(2)),
      torqueS1Nm: Number(torqueS1Nm.toFixed(2)),
      torqueS6Nm: Number(torqueS6Nm.toFixed(2)),
    };
  }

  const powerS1Kw = ratedPowerKwS1 * highRpmTaper;
  const powerS6Kw = peakPowerKwS6 * highRpmTaper;
  const torqueS1Nm = Math.min(maxTorqueNmS1, (9550 * powerS1Kw) / clampedRpm);
  const torqueS6Nm = Math.min(maxTorqueNmS6, (9550 * powerS6Kw) / clampedRpm);

  return {
    powerS1Kw: Number(powerS1Kw.toFixed(2)),
    powerS6Kw: Number(powerS6Kw.toFixed(2)),
    torqueS1Nm: Number(torqueS1Nm.toFixed(2)),
    torqueS6Nm: Number(torqueS6Nm.toFixed(2)),
  };
}

export function getSpindleLimitsAtRpm(machine: MachineSpec, rpm: number) {
  return computeSpindleLimits(
    rpm,
    machine.maxRPM,
    machine.cornerRPM,
    machine.ratedPowerKwS1,
    machine.peakPowerKwS6,
    machine.maxTorqueNmS1,
    machine.maxTorqueNmS6
  );
}

export const MACHINE_PRESETS: MachineSpec[] = [
  {
    id: 'sw-4axis-twin-hsk63',
    name: 'SW 4-Axis Twin-Spindle (BA W04-22 / HSK-A63)',
    spindleCount: 2,
    taper: 'HSK-A63',
    maxRPM: 17500,
    ratedPowerKwS1: 22,
    peakPowerKwS6: 32,
    maxTorqueNmS1: 85,
    maxTorqueNmS6: 120,
    cornerRPM: 2500,
    efficiency: 0.88,
    rapidFeedMmMin: 45000,
    atcTimeSec: 3.2,
    indexTimeSec: 1.8,
    loadUnloadTimeSec: 24,
    hourlyRateINR: 3200,
    hourlyRateUSD: 38,
    powerCurvePoints: buildPowerCurve(17500, 2500, 22, 32, 85, 120),
  },
  {
    id: 'vmc-3axis-bt40',
    name: 'High-Speed 3-Axis VMC (BT40 / 15k RPM)',
    spindleCount: 1,
    taper: 'BT40',
    maxRPM: 15000,
    ratedPowerKwS1: 15,
    peakPowerKwS6: 22,
    maxTorqueNmS1: 95,
    maxTorqueNmS6: 135,
    cornerRPM: 1500,
    efficiency: 0.85,
    rapidFeedMmMin: 36000,
    atcTimeSec: 2.5,
    indexTimeSec: 0,
    loadUnloadTimeSec: 30,
    hourlyRateINR: 1650,
    hourlyRateUSD: 20,
    powerCurvePoints: buildPowerCurve(15000, 1500, 15, 22, 95, 135),
  },
  {
    id: 'hmc-5axis-hsk63',
    name: '5-Axis Precision HMC (HSK-A63 / 20k RPM)',
    spindleCount: 1,
    taper: 'HSK-A63',
    maxRPM: 20000,
    ratedPowerKwS1: 26,
    peakPowerKwS6: 38,
    maxTorqueNmS1: 105,
    maxTorqueNmS6: 145,
    cornerRPM: 2400,
    efficiency: 0.9,
    rapidFeedMmMin: 50000,
    atcTimeSec: 2.8,
    indexTimeSec: 1.5,
    loadUnloadTimeSec: 20,
    hourlyRateINR: 2800,
    hourlyRateUSD: 34,
    powerCurvePoints: buildPowerCurve(20000, 2400, 26, 38, 105, 145),
  },
  {
    id: 'vmc-heavy-bt50',
    name: 'Heavy-Duty Geared VMC (BT50 / 8k RPM)',
    spindleCount: 1,
    taper: 'BT50',
    maxRPM: 8000,
    ratedPowerKwS1: 25,
    peakPowerKwS6: 35,
    maxTorqueNmS1: 280,
    maxTorqueNmS6: 390,
    cornerRPM: 850,
    efficiency: 0.84,
    rapidFeedMmMin: 24000,
    atcTimeSec: 4.5,
    indexTimeSec: 0,
    loadUnloadTimeSec: 35,
    hourlyRateINR: 2100,
    hourlyRateUSD: 25,
    powerCurvePoints: buildPowerCurve(8000, 850, 25, 35, 280, 390),
  },
];

export function getMachineById(id: string): MachineSpec {
  return MACHINE_PRESETS.find((m) => m.id === id) ?? MACHINE_PRESETS[0];
}
