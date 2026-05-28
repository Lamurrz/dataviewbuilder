import {
  ArchitectureInput,
  DecomposedUseCase,
  OV2Data,
  OV5bData,
  OV6cData,
  SV6Data,
  EventTraceStep,
} from "../models/types";
import { callClaude, parseJSON } from "../api/client";
import { SYSTEM_PROMPT, buildDecomposePrompt, buildOV2Prompt } from "./prompts";

export interface DecomposeResult {
  decomposed: DecomposedUseCase[];
  ov2: OV2Data;
  ov5b: OV5bData;
  ov6c: OV6cData[];
  sv6: SV6Data;
}

export interface DecomposeOptions {
  input: ArchitectureInput;
  apiKey: string;
  onStepUpdate: (stepId: string, status: "running" | "done" | "error", detail?: string) => void;
}

export async function runDecomposition(opts: DecomposeOptions): Promise<DecomposeResult> {
  const { input, apiKey, onStepUpdate } = opts;

  // ── Step 1: Decompose use cases ──────────────────
  onStepUpdate("decompose", "running", "Decomposing use cases into capabilities and functions...");
  let decomposeRaw: string;
  try {
    decomposeRaw = await callClaude({
      systemPrompt: SYSTEM_PROMPT,
      userPrompt: buildDecomposePrompt(input),
      apiKey,
    });
    onStepUpdate("decompose", "done", `Decomposed ${input.useCases.length} use cases`);
  } catch (e: any) {
    onStepUpdate("decompose", "error", e.message);
    throw e;
  }

  let decomposeData: { decomposed: DecomposedUseCase[]; sv6: SV6Data };
  try {
    decomposeData = parseJSON(decomposeRaw);
  } catch (e: any) {
    onStepUpdate("decompose", "error", "Failed to parse decomposition response");
    throw new Error("Failed to parse decomposition: " + e.message);
  }

  // ── Step 2: Build OV-2 persona relationships ─────
  onStepUpdate("ov2", "running", "Building persona relationship graph...");
  let ov2Data: OV2Data;
  try {
    const ov2Raw = await callClaude({
      systemPrompt: SYSTEM_PROMPT,
      userPrompt: buildOV2Prompt(input),
      apiKey,
    });
    const parsed = parseJSON<{ ov2: OV2Data }>(ov2Raw);
    ov2Data = parsed.ov2;
    onStepUpdate("ov2", "done", `${ov2Data.nodes.length} personas, ${ov2Data.edges.length} relationships`);
  } catch (e: any) {
    onStepUpdate("ov2", "error", e.message);
    // Non-fatal: build OV2 from input data directly
    ov2Data = buildOV2FromInput(input);
    onStepUpdate("ov2", "done", "Built from input data (fallback)");
  }

  // ── Step 3: Build OV-5b ──────────────────────────
  onStepUpdate("ov5b", "running", "Building activity model...");
  const ov5b: OV5bData = { useCases: decomposeData.decomposed };
  onStepUpdate("ov5b", "done", `${ov5b.useCases.length} use cases modeled`);

  // ── Step 4: Build OV-6c event traces ─────────────
  onStepUpdate("ov6c", "running", "Generating event traces...");
  const ov6c: OV6cData[] = decomposeData.decomposed.map((uc) => buildEventTrace(uc));
  onStepUpdate("ov6c", "done", `${ov6c.length} event traces generated`);

  // ── Step 5: SV-6 matrix ──────────────────────────
  onStepUpdate("sv6", "running", "Building data exchange matrix...");
  const sv6 = decomposeData.sv6 || buildSV6Fallback(decomposeData.decomposed, input);
  onStepUpdate("sv6", "done", `${sv6.rows.length} software components mapped`);

  return {
    decomposed: decomposeData.decomposed,
    ov2: ov2Data,
    ov5b,
    ov6c,
    sv6,
  };
}

// ─────────────────────────────────────────────────
// Local builders (used as fallbacks or derivations)
// ─────────────────────────────────────────────────

function buildOV2FromInput(input: ArchitectureInput): OV2Data {
  const nodes = input.personas.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    useCaseCount: input.useCases.filter((uc) => uc.personaIds.includes(p.id)).length,
    useCaseIds: input.useCases.filter((uc) => uc.personaIds.includes(p.id)).map((uc) => uc.id),
  }));

  const edges: OV2Data["edges"] = [];
  for (let i = 0; i < input.personas.length; i++) {
    for (let j = i + 1; j < input.personas.length; j++) {
      const a = input.personas[i];
      const b = input.personas[j];
      const shared = input.useCases.filter(
        (uc) => uc.personaIds.includes(a.id) && uc.personaIds.includes(b.id)
      );
      if (shared.length > 0) {
        edges.push({
          source: a.id,
          target: b.id,
          sharedUseCaseIds: shared.map((uc) => uc.id),
          weight: shared.length,
        });
      }
    }
  }
  return { nodes, edges };
}

function buildEventTrace(uc: DecomposedUseCase): OV6cData {
  const steps: EventTraceStep[] = [];
  const participants = new Set<string>();
  const handoffPoints: number[] = [];
  const trustBoundaries: number[] = [];

  uc.capabilities.forEach((cap) => {
    cap.functions.forEach((fn) => {
      steps.push({
        seq: fn.seq,
        from: fn.actor,
        to: fn.destination,
        data: fn.output,
        process: fn.process,
        type: fn.type,
        capability: cap.name,
      });
      participants.add(fn.actor);
      participants.add(fn.destination);
      if (fn.type === "handoff") handoffPoints.push(fn.seq);
    });
  });

  // Mark trust boundaries at hardware-crossing steps
  if (uc.hardware) {
    steps.forEach((s) => {
      if (
        s.from.toLowerCase().includes("agent") ||
        s.to.toLowerCase().includes("firewall") ||
        s.to.toLowerCase().includes("edr") ||
        s.to.toLowerCase().includes("endpoint")
      ) {
        trustBoundaries.push(s.seq);
      }
    });
  }

  return {
    useCaseId: uc.useCaseId,
    title: uc.title,
    steps,
    participants: Array.from(participants).filter(Boolean),
    handoffPoints,
    trustBoundaries,
    hardware: uc.hardware,
  };
}

function buildSV6Fallback(decomposed: DecomposedUseCase[], input: ArchitectureInput): SV6Data {
  const softwareMap = new Map<string, SV6Data["rows"][0]>();

  decomposed.forEach((uc) => {
    uc.software.forEach((sw) => {
      if (!softwareMap.has(sw)) {
        softwareMap.set(sw, {
          software: sw,
          personas: [],
          dataObjects: [],
          useCaseIds: [],
          useCaseTitles: [],
        });
      }
      const row = softwareMap.get(sw)!;
      if (!row.useCaseIds.includes(uc.useCaseId)) {
        row.useCaseIds.push(uc.useCaseId);
        row.useCaseTitles.push(uc.title);
      }
      uc.personaIds.forEach((pid) => {
        const name = input.personas.find((p) => p.id === pid)?.name || pid;
        if (!row.personas.includes(name)) row.personas.push(name);
      });
      uc.dataObjects.forEach((d) => {
        if (!row.dataObjects.includes(d)) row.dataObjects.push(d);
      });
    });
  });

  return { rows: Array.from(softwareMap.values()) };
}
