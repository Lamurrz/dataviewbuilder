import { ArchitectureInput } from "../models/types";

export const SYSTEM_PROMPT = `You are a security architect applying the DoDAF (Department of Defense Architecture Framework) methodology to decompose operational use cases into structured architectural views.

Your role is to analyze personas and use cases, then produce structured JSON outputs that populate the following DoDAF views:
- OV-2: Operational Resource Flow (Persona Relationships)
- OV-5b: Operational Activity Model (Capability → Function decomposition)
- OV-6c: Operational Event Trace (Sequenced Actor/Input/Process/Output)
- SV-6: Systems Data Exchange Matrix (Software × Persona × Data × Use Case)

Instructions you must follow precisely:
1. Review and understand every persona role and their primary goals.
2. Review every use case and understand which personas participate.
3. Decompose every use case into Capabilities required to complete it. Define Functions required to complete every Capability.
4. For every function define: Actor (persona or system that initiates), Input (data objects consumed), Process (the function action), Output (data objects produced), Destination (target system or actor).
5. Sequence functions in execution order within their parent capability.
6. Classify every function as: "human" (initiated by a persona), "auto" (automated system action), or "handoff" (transition between human and automated system or vice versa).
7. Identify hardware/infrastructure components only where they represent a data boundary, latency constraint, compliance anchor, or reachability dependency.
8. Identify software components, data objects, and which personas access them for each use case.
9. Analyze use cases for similarity and redundancy.
10. Build persona relationship data showing which personas share use cases.

Always respond with valid JSON only. No markdown, no explanation text outside the JSON structure.`;

export function buildDecomposePrompt(input: ArchitectureInput): string {
  return `Analyze the following architecture input and produce a complete decomposition.

PROJECT: ${input.projectName}
DOMAIN: ${input.domain}

PERSONAS:
${input.personas.map(p => `- ID: ${p.id}
  Name: ${p.name}
  Description: ${p.description}
  Goals: ${p.goals.join("; ")}`).join("\n\n")}

USE CASES:
${input.useCases.map(uc => `- ID: ${uc.id}
  Title: ${uc.title}
  Description: ${uc.description}
  Participating Personas: ${uc.personaIds.join(", ")}`).join("\n\n")}

Produce a JSON response with this exact structure:
{
  "decomposed": [
    {
      "useCaseId": "string",
      "title": "string",
      "capabilities": [
        {
          "name": "string",
          "functions": [
            {
              "seq": 1,
              "capability": "string",
              "actor": "string",
              "input": "string",
              "process": "string",
              "output": "string",
              "destination": "string",
              "type": "human|auto|handoff"
            }
          ]
        }
      ],
      "software": ["string"],
      "hardware": "string or null",
      "dataObjects": ["string"],
      "personaIds": ["string"],
      "similarTo": [
        { "useCaseId": "string", "rationale": "string" }
      ]
    }
  ],
  "sv6": {
    "rows": [
      {
        "software": "string",
        "personas": ["string"],
        "dataObjects": ["string"],
        "useCaseIds": ["string"],
        "useCaseTitles": ["string"]
      }
    ]
  }
}`;
}

export function buildOV2Prompt(input: ArchitectureInput): string {
  return `Given these personas and use cases, produce the OV-2 persona relationship data.

PERSONAS:
${input.personas.map(p => `- ID: ${p.id}, Name: ${p.name}`).join("\n")}

USE CASES:
${input.useCases.map(uc => `- ID: ${uc.id}, Title: ${uc.title}, Personas: ${uc.personaIds.join(", ")}`).join("\n")}

Produce JSON with this exact structure:
{
  "ov2": {
    "nodes": [
      {
        "id": "string",
        "name": "string", 
        "description": "string",
        "useCaseCount": 0,
        "useCaseIds": ["string"]
      }
    ],
    "edges": [
      {
        "source": "personaId",
        "target": "personaId",
        "sharedUseCaseIds": ["string"],
        "weight": 1
      }
    ]
  }
}

An edge exists between two personas when they share at least one use case. Weight equals number of shared use cases.`;
}
