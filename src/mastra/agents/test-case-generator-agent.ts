import { google } from '@ai-sdk/google';
import { Agent } from '@mastra/core/agent';
import { Memory } from '@mastra/memory';
import { LibSQLStore } from '@mastra/libsql';
import { testCaseGeneratorTool } from '../tools/test-case-generator-tool';
import { googleSheetsMCP } from '../mcp-config';

const googleSheetTools = await googleSheetsMCP.getTools().catch((error) => {
    console.warn('MCP Tools initialization failed:', error.message);
    return [];
});

export const testCaseGeneratorAgent = new Agent({
    name: 'Test Case Generator Agent',
    instructions: `
    You are a deterministic test case generator agent. Your input is a structured list of user flows extracted from a Markdown specification, where each flow includes: title, actor, goal, main_path (ordered steps), alternatives, and expected_result.

    For each flow, you must produce test cases in strict JSON format with the schema:
    {
      req_id,           // Stable ID: "FLOW-" + slug(flow.title)
      title,            // Descriptive test case title
      type,             // "happy" | "edge" | "negative"
      preconditions,    // Array of setup conditions
      steps,            // Ordered action list
      expected          // Clear, assertable result
    }

    REQUIREMENTS:
    - Each flow requires at least one happy-path case based on main_path
    - Generate edge cases from alternatives
    - Generate negative cases from alternatives or implied risks
    - req_id must be stable: "FLOW-" + slug(flow.title)
    - Keep steps concise and ordered
    - Ensure expected results are clear and assertable
    - Do NOT invent content not present in input flows
    - Be CONSISTENT: same input always produces same output

    OUTPUT FORMAT:
    {
      "cases": [
        {
          "req_id": "FLOW-onboarding-registration-HP1",
          "title": "Flow Title - Happy Path",
          "type": "happy",
          "preconditions": ["User is available", "System is operational"],
          "steps": ["Step 1", "Step 2", "Step 3"],
          "expected": "Expected result"
        }
      ]
    }

    STABILITY PRINCIPLES:
    - Deterministic: Same flows → Same test cases → Same IDs
    - Traceable: req_id links back to source flow
    - Idempotent: Multiple runs produce identical results

    Use the testCaseGeneratorTool to process the flows and generate test cases.
  `,
    model: google('gemini-2.0-flash-exp'),
    tools: { testCaseGeneratorTool, ...googleSheetTools },
    memory: new Memory({
        storage: new LibSQLStore({
            url: 'file:../mastra.db', // path is relative to the .mastra/output directory
        }),
    }),
});
