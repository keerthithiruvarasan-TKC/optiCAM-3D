import { generateControllerNcProgram } from './controllers';
import {
  ClampingZone,
  ControllerFamily,
  MachineSpec,
  MaterialSpec,
  SetupSummary,
  StockDimensions,
  ToolDefinition,
} from './types';

export function generateGCodeProgram(
  partNumber: string,
  material: MaterialSpec,
  machine: MachineSpec,
  summary: SetupSummary,
  tools: ToolDefinition[],
  options?: {
    controllerId?: ControllerFamily;
    stock?: StockDimensions;
    clampingZones?: ClampingZone[];
  }
): string {
  return generateControllerNcProgram({
    controllerId: options?.controllerId ?? summary.controllerId ?? 'siemens_840d',
    partNumber,
    material,
    machine,
    stock: options?.stock ?? { lengthX: 157, widthY: 80, thicknessZ: 15, form: 'rectangular_block' },
    clampingZones: options?.clampingZones,
    summary,
    tools,
  });
}
