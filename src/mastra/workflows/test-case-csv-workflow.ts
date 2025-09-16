import { createStep, createWorkflow } from "@mastra/core/workflows";
import { z } from "zod";
import { parseMarkdownTool } from "../tools/parser-tool";
import { testCaseGeneratorTool } from "../tools/test-case-generator-tool";
import { csvWriterTool } from "../tools/csv-writer-tool";

// Utility: CSV escape
function csvEscape(value: string): string {
  if (value == null) return "";
  const v = String(value);
  if (/[",\n]/.test(v)) {
    return '"' + v.replace(/"/g, '""') + '"';
  }
  return v;
}

// Step 1: Parse Markdown
const parseMarkdownStep = createStep({
  id: "parse-markdown-csv",
  name: "Parse Markdown Content",
  description: "Extract structured user flows from Markdown specification",
  inputSchema: z.object({
    markdownContent: z
      .string()
      .optional()
      .describe("Raw Markdown content to process"),
    fileContent: z
      .string()
      .optional()
      .describe("Content from uploaded Markdown file"),
    fileName: z.string().optional().describe("Name of the uploaded file"),
    specId: z.string().optional().describe("Optional explicit spec id"),
  }),
  outputSchema: z.object({
    flows: z.array(
      z.object({
        title: z.string(),
        actor: z.string(),
        goal: z.string(),
        main_path: z.array(z.string()),
        alternatives: z.array(z.string()),
        expected_result: z.string(),
      })
    ),
    specId: z.string(),
  }),
  execute: async ({ inputData }) => {
    console.log("📖 [CSV WF] Step 1: Parsing Markdown content...");

    if (!inputData) throw new Error("No input data provided");
    const content = inputData.fileContent || inputData.markdownContent || "";
    if (!content)
      throw new Error(
        "No content provided. Provide markdownContent or upload a Markdown file."
      );

    const derivedSpecId = inputData.fileName
      ? inputData.fileName
          .replace(/\.md$/, "")
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, "-")
      : `spec-${Date.now()}`;
    const specId = inputData.specId || derivedSpecId;

    const result = await parseMarkdownTool.execute({
      context: { markdownContent: content },
    });

    console.log(`✅ [CSV WF] Parsed ${result.flows.length} user flows`);

    return {
      flows: result.flows,
      specId,
    };
  },
});

// Step 2: Generate Test Cases
const generateTestCasesStep = createStep({
  id: "generate-test-cases-csv",
  name: "Generate Test Cases",
  description: "Generate comprehensive test cases from parsed user flows",
  inputSchema: z.object({
    flows: z.array(
      z.object({
        title: z.string(),
        actor: z.string(),
        goal: z.string(),
        main_path: z.array(z.string()),
        alternatives: z.array(z.string()),
        expected_result: z.string(),
      })
    ),
    specId: z.string(),
  }),
  outputSchema: z.object({
    testCases: z.array(
      z.object({
        test_case_id: z.string(),
        module: z.string(),
        priority: z.string(),
        test_case_description: z.string(),
        preconditions: z.array(z.string()),
        test_steps: z.array(z.string()),
        expected_results: z.string(),
        test_type: z.string(),
      })
    ),
    specId: z.string(),
  }),
  execute: async ({ inputData }) => {
    console.log("🧪 [CSV WF] Step 2: Generating test cases...");
    if (!inputData || !inputData.flows)
      throw new Error("No user flows available from parsing step");

    const result = await testCaseGeneratorTool.execute({
      context: { flows: inputData.flows },
    });

    console.log(`✅ [CSV WF] Generated ${result.cases.length} test cases`);
    return {
      testCases: result.cases,
      specId: inputData.specId,
    };
  },
});

// Step 3: Write CSV to test-outputs via tool
const writeCsvStep = createStep({
  id: "write-csv",
  name: "Write CSV to test-outputs",
  description: "Serialize test cases to CSV and write to test-outputs directory",
  inputSchema: z.object({
    testCases: z.array(
      z.object({
        test_case_id: z.string(),
        module: z.string(),
        priority: z.string(),
        test_case_description: z.string(),
        preconditions: z.array(z.string()),
        test_steps: z.array(z.string()),
        expected_results: z.string(),
        test_type: z.string(),
      })
    ),
    specId: z.string(),
  }),
  outputSchema: z.object({
    specId: z.string(),
    filePath: z.string(),
    headers: z.array(z.string()),
    rowsWritten: z.number(),
  }),
  execute: async ({ inputData }) => {
    console.log("📦 [CSV WF] Step 3: Writing CSV via csvWriterTool...");
    if (!inputData || !inputData.testCases)
      throw new Error("No test cases available for CSV writing");

    const { specId, testCases } = inputData;
    const result = await csvWriterTool.execute({
      context: { specId, testCases },
    });

    console.log(`✅ [CSV WF] CSV written: ${result.filePath}`);
    console.log(
      `📊 [CSV WF] Summary — rows: ${result.rowsWritten}, columns: ${result.headers.length}`
    );

    return result;
  },
});

// Create the workflow using the step-based approach
export const testCaseCsvWorkflow = createWorkflow({
  id: "test-case-csv-workflow",
  name: "Test Case Generation to CSV Workflow",
  description:
    "Parses Markdown, generates test cases, and writes them to test-outputs as CSV",
  inputSchema: z.object({
    markdownContent: z
      .string()
      .optional()
      .describe("Raw Markdown content to process"),
    fileContent: z
      .string()
      .optional()
      .describe("Content from uploaded Markdown file"),
    fileName: z.string().optional().describe("Name of the uploaded file"),
    specId: z
      .string()
      .optional()
      .describe(
        "Stable identifier for the spec (auto-generated if not provided)"
      ),
  }),
  outputSchema: z.object({
    specId: z.string(),
    filePath: z.string(),
    headers: z.array(z.string()),
    rowsWritten: z.number(),
  }),
})
  .then(parseMarkdownStep)
  .then(generateTestCasesStep)
  .then(writeCsvStep);

// Commit the workflow
testCaseCsvWorkflow.commit();

// Note: export is already provided by the const declaration above.
