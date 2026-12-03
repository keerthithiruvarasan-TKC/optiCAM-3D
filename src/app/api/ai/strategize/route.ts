import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { getControllerById } from '@/lib/cam/controllers';
import { getMaterialById } from '@/lib/cam/materials';
import { runLeastCostOptimizer } from '@/lib/cam/optimizer';
import {
  AiStrategyResponse,
  AiTierMode,
  ClampingZone,
  EconomicsConfig,
  MachineSpec,
  MachiningArea,
  StockDimensions,
  ToolDefinition,
} from '@/lib/cam/types';

export const runtime = 'nodejs';

function buildHeuristicFallbackStrategy(params: {
  partNumber: string;
  materialId: string;
  machine: MachineSpec;
  stock: StockDimensions;
  clampingZones: ClampingZone[];
  tools: ToolDefinition[];
  areas: MachiningArea[];
  economics: EconomicsConfig;
  tier: AiTierMode;
}): AiStrategyResponse {
  const material = getMaterialById(params.materialId);
  const controller = getControllerById(params.economics.controllerId);
  const opt = runLeastCostOptimizer(
    params.areas,
    params.tools,
    material,
    params.machine,
    params.economics,
    'ALL',
    { stock: params.stock, clampingZones: params.clampingZones }
  );

  const clampNames =
    params.clampingZones.filter((c) => c.enabled).map((c) => `${c.name} (${c.clampType})`).join(', ') ||
    'Standard hydraulic vise / fixture';

  return {
    provider: 'physics-heuristic-fallback',
    modelUsed: 'OptiCAM Physics Co-Pilot (Connect Gemini Key for Live LLM)',
    tier: params.tier,
    executiveSummary: `Analyzed ${params.partNumber} in ${material.name} (${material.hardnessHRC} HRC) from ${(params.stock.form ?? 'rectangular_block').replace(/_/g, ' ')} blank on ${params.machine.name}. Upgrading roughing pockets to Trochoidal HEM / High-Feed and drilling to Chip-Break saves ${opt.savings.costSavedPct}% cost/part (${opt.savings.cycleTimeSavedSec}s/part).`,
    clampingStrategy: `Active workholding: ${clampNames}. Keep radial cutting force below 450 N during finishing and verify >= 2.0 mm radial tool clearance around all clamp keep-out zones.`,
    controllerRecommendations: [
      `Enable ${controller.hsmSmoothingCode} on ${controller.name} to prevent look-ahead feedrate droop during tight trochoidal arcs.`,
      `Use native canned cycles (${controller.cannedCyclesSummary.slice(0, 3).join(', ')}) for hole-making to shrink NC program memory footprint.`,
      material.hardnessHRC >= 36
        ? `Prefer Helical Thread Milling over Rigid Tapping in ${material.hardnessHRC} HRC ${material.name} to eliminate tap breakage.`
        : `Use synchronized Rigid Tapping or Helical Thread Milling with through-spindle coolant.`,
    ],
    cycleUpgrades: opt.recommendations.slice(0, 8).map((r) => ({
      areaId: r.areaId,
      areaName: r.areaName,
      suggestedCycle: r.recommendedCycle,
      vc: r.recommendedParams.vc,
      fz: r.recommendedParams.fz,
      ae: r.recommendedParams.ae,
      ap: r.recommendedParams.ap,
      reason: r.rationale,
    })),
    estimatedSavingsNote: `Projected savings: ₹${opt.savings.costSavedPerPartINR.toFixed(2)}/part (${opt.savings.costSavedPct}%), ₹${opt.savings.annualSavingsINR.toLocaleString('en-IN')}/year across ${params.economics.annualVolume.toLocaleString()} pcs.`,
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      mode: 'strategy' | 'chat' | 'extract_tool';
      tier?: AiTierMode;
      apiKey?: string;
      preferredModel?: 'gemini-2.5-flash' | 'gemini-2.5-pro';
      partNumber?: string;
      materialId?: string;
      machine?: MachineSpec;
      stock?: StockDimensions;
      clampingZones?: ClampingZone[];
      tools?: ToolDefinition[];
      areas?: MachiningArea[];
      economics?: EconomicsConfig;
      userMessage?: string;
      attachmentDataUrl?: string;
      attachmentMimeType?: string;
    };

    const tier: AiTierMode = body.tier ?? 'free_tier';
    const effectiveKey = (body.apiKey?.trim() || process.env.GEMINI_API_KEY || '').trim();
    const modelName =
      tier === 'pro_subscription' && body.preferredModel === 'gemini-2.5-pro'
        ? 'gemini-2.5-pro'
        : 'gemini-2.5-flash';

    // Mode 1: Extract Tool Specs from Uploaded 2D Image / PDF Drawing
    if (body.mode === 'extract_tool') {
      if (!effectiveKey) {
        return NextResponse.json(
          {
            error:
              'Connect a Free-Tier or Pro Gemini API Key in the AI Strategist header to extract tool dimensions from PDF/image drawings.',
          },
          { status: 400 }
        );
      }
      if (!body.attachmentDataUrl) {
        return NextResponse.json(
          { error: 'attachmentDataUrl is required for tool extraction' },
          { status: 400 }
        );
      }

      const base64Data = body.attachmentDataUrl.includes(',')
        ? body.attachmentDataUrl.split(',')[1]
        : body.attachmentDataUrl;
      const mimeType = body.attachmentMimeType || 'application/pdf';

      const ai = new GoogleGenAI({ apiKey: effectiveKey });
      const response = await ai.models.generateContent({
        model: modelName,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { data: base64Data, mimeType } },
              {
                text: `Extract cutting tool geometric specifications from this engineering tool drawing/datasheet. Return ONLY valid JSON with keys:
{
  "name": string,
  "category": "high_feed" | "endmill" | "bullnose" | "ballnose" | "face_mill" | "drill" | "chamfer" | "threadmill" | "tap" | "reamer" | "boring_bar" | "backchamfer" | "formtool",
  "diameterMm": number,
  "cornerRadiusMm": number,
  "tipAngleDeg": number | null,
  "fluteLengthMm": number,
  "shankDiameterMm": number,
  "overallLengthMm": number,
  "flutes": number,
  "notes": string
}`,
              },
            ],
          },
        ],
        config: { responseMimeType: 'application/json' },
      });

      const parsed = JSON.parse(response.text || '{}');
      return NextResponse.json({ extractedTool: parsed, modelUsed: modelName });
    }

    // Mode 2: Interactive CAM Engineer Chat
    if (body.mode === 'chat') {
      const material = getMaterialById(body.materialId || '17-4ph-h900');
      const controller = getControllerById(body.economics?.controllerId);

      if (!effectiveKey) {
        return NextResponse.json({
          provider: 'physics-heuristic-fallback',
          modelUsed: 'OptiCAM Offline Advisor (Free Fallback)',
          reply: `**[Offline CAM Co-Pilot — Connect a Free Gemini API Key above for live ${modelName} reasoning]**\n\nFor **${material.name}** on **${controller.name}**:\n- Recommended Trochoidal HEM speed: **${material.recommendedVc.trochoidal_hem} m/min** (ae = 8–12% Dc, ap = 1.2–1.5×Dc, chip thickness hm = ${material.defaultHm.trochoidal_hem} mm).\n- Recommended High-Feed speed: **${material.recommendedVc.high_feed} m/min**.\n- Activate \`${controller.hsmSmoothingCode}\` to maintain feedrate accuracy around tight pocket corners.\n- Check Clamping Zones in the 3D viewport to ensure >= 2 mm cutter clearance.`,
        });
      }

      const ai = new GoogleGenAI({ apiKey: effectiveKey });
      const parts: Array<
        { text: string } | { inlineData: { data: string; mimeType: string } }
      > = [];

      if (body.attachmentDataUrl) {
        const b64 = body.attachmentDataUrl.includes(',')
          ? body.attachmentDataUrl.split(',')[1]
          : body.attachmentDataUrl;
        parts.push({
          inlineData: {
            data: b64,
            mimeType: body.attachmentMimeType || 'image/png',
          },
        });
      }

      parts.push({
        text: `You are a Principal CNC CAM & Tooling Applications Engineer (Siemens 840D / Fanuc / Heidenhain / Multi-Axis Milling specialist).
Context:
- Part: ${body.partNumber || 'Custom Component'}
- Material: ${material.name} (${material.hardnessHRC} HRC, kc1.1=${material.kc1_1} N/mm²)
- Stock Form: ${body.stock?.form || 'rectangular_block'} (${body.stock?.lengthX}x${body.stock?.widthY}x${body.stock?.thicknessZ} mm, condition: ${body.stock?.inputCondition || 'annealed_cold_drawn'})
- Machine: ${body.machine?.name || 'CNC Machining Center'} (${body.machine?.spindleCount || 1} spindle, ${body.machine?.ratedPowerKwS1 || 20} kW)
- Controller: ${controller.name}
- Active Tools: ${(body.tools || []).slice(0, 12).map((t) => `${t.toolNumber} ${t.name} Ø${t.diameterMm}`).join(', ')}
- Active Clamps: ${(body.clampingZones || []).map((c) => `${c.name} (${c.clampType})`).join(', ') || 'None'}

User Question: ${body.userMessage || 'Recommend optimal machining strategy.'}
Give concise, actionable shop-floor engineering guidance with exact Vc, fz, ae, ap, and controller G/cycle codes.`,
      });

      const response = await ai.models.generateContent({
        model: modelName,
        contents: [{ role: 'user', parts }],
      });

      return NextResponse.json({
        provider: 'gemini-live',
        modelUsed: modelName,
        reply: response.text || 'No response generated.',
      });
    }

    // Mode 3: Full Structured CAM Strategy Synthesis
    if (
      !body.machine ||
      !body.stock ||
      !Array.isArray(body.tools) ||
      !Array.isArray(body.areas) ||
      !body.economics
    ) {
      return NextResponse.json(
        { error: 'machine, stock, tools, areas, and economics are required' },
        { status: 400 }
      );
    }

    if (!effectiveKey) {
      return NextResponse.json(
        buildHeuristicFallbackStrategy({
          partNumber: body.partNumber || 'CUSTOM-PART',
          materialId: body.materialId || '17-4ph-h900',
          machine: body.machine,
          stock: body.stock,
          clampingZones: body.clampingZones || [],
          tools: body.tools,
          areas: body.areas,
          economics: body.economics,
          tier,
        })
      );
    }

    const material = getMaterialById(body.materialId || '17-4ph-h900');
    const controller = getControllerById(body.economics.controllerId);
    const ai = new GoogleGenAI({ apiKey: effectiveKey });

    const prompt = `You are an expert CNC CAM & Toolpath Optimization AI. Analyze this machining setup and return ONLY valid JSON matching the exact schema below.

Part: ${body.partNumber || 'CUSTOM-PART'}
Material: ${material.name} (Hardness ${material.hardnessHRC} HRC, kc1.1=${material.kc1_1} N/mm², recommended Vc: HFM=${material.recommendedVc.high_feed}, Trochoidal=${material.recommendedVc.trochoidal_hem}, Drill=${material.recommendedVc.chipbreak_drill})
Stock: form=${body.stock.form || 'rectangular_block'}, condition=${body.stock.inputCondition || 'annealed_cold_drawn'}, dims=${body.stock.lengthX}x${body.stock.widthY}x${body.stock.thicknessZ} mm
Machine: ${body.machine.name} (${body.machine.spindleCount}x spindle, ${body.machine.ratedPowerKwS1} kW, ${body.machine.maxTorqueNmS1} Nm, ${body.machine.maxRPM} RPM)
Controller: ${controller.name} (${controller.hsmSmoothingCode})
Clamping Zones: ${JSON.stringify(
      (body.clampingZones || []).map((c) => ({
        name: c.name,
        type: c.clampType,
        rigidity: c.rigidity,
        pos: [c.x, c.y, c.zTop],
      }))
    )}
Machining Areas: ${JSON.stringify(
      body.areas.slice(0, 18).map((a) => ({
        areaId: a.id,
        areaName: a.name,
        featureType: a.featureType,
        currentCycle: a.cycle,
        depthMm: Number((a.zTop - a.zBottom).toFixed(2)),
        currentParams: a.params,
      }))
    )}

Allowed suggestedCycle values ONLY:
"high_feed" | "face_mill_zig" | "trochoidal_hem" | "adaptive_clearing" | "plunge_roughing" | "circular_bore_mill" | "conventional_pocket" | "contour_finish" | "spiral_finish" | "rest_machining" | "chipbreak_drill" | "peck_drill" | "rigid_tap" | "helical_threadmill" | "ream" | "chamfer_2d" | "back_chamfer"

Required JSON schema:
{
  "executiveSummary": "string",
  "clampingStrategy": "string",
  "controllerRecommendations": ["string", "string", "string"],
  "cycleUpgrades": [
    {
      "areaId": "exact areaId from input",
      "areaName": "string",
      "suggestedCycle": "allowed cycle string",
      "vc": number,
      "fz": number,
      "ae": number,
      "ap": number,
      "reason": "string"
    }
  ],
  "estimatedSavingsNote": "string"
}`;

    const response = await ai.models.generateContent({
      model: modelName,
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });

    const parsed = JSON.parse(response.text || '{}');
    const result: AiStrategyResponse = {
      provider: 'gemini-live',
      modelUsed: modelName,
      tier,
      executiveSummary:
        parsed.executiveSummary || `Gemini ${modelName} optimized strategy generated.`,
      clampingStrategy:
        parsed.clampingStrategy || 'Maintain rigid clamping and verify toolpath clearance.',
      controllerRecommendations: Array.isArray(parsed.controllerRecommendations)
        ? parsed.controllerRecommendations
        : [controller.hsmSmoothingCode],
      cycleUpgrades: Array.isArray(parsed.cycleUpgrades) ? parsed.cycleUpgrades : [],
      estimatedSavingsNote:
        parsed.estimatedSavingsNote || 'Apply cycle upgrades below to recalculate exact 3D savings.',
    };

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Gemini AI strategist failed' },
      { status: 500 }
    );
  }
}
