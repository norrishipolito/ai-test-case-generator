import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import fs from "node:fs/promises";
import path from "node:path";

function csvEscape(value: string): string {
  if (value == null) return "";
  const v = String(value);
  if (/[",\n]/.test(v)) {
    return '"' + v.replace(/"/g, '""') + '"';
  }
  return v;
}

export const csvWriterTool = createTool({
  id: "write-test-cases-csv",
  description:
    "Write generated test cases to a CSV file in the test-outputs directory",
  inputSchema: z.object({
    specId: z.string().describe("Stable identifier that names the CSV file"),
    testCases: z
      .array(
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
      )
      .describe("Test cases to serialize into CSV"),
  }),
  outputSchema: z.object({
    specId: z.string(),
    filePath: z.string(),
    headers: z.array(z.string()),
    rowsWritten: z.number(),
  }),
  execute: async ({ context }) => {
    const { specId, testCases } = context as {
      specId: string;
      testCases: Array<{
        test_case_id: string;
        module: string;
        priority: string;
        test_case_description: string;
        preconditions: string[];
        test_steps: string[];
        expected_results: string;
        test_type: string;
      }>;
    };

    console.log("🔄 [CSV Tool] Begin writing CSV...");
    if (!specId) throw new Error("specId is required for CSV output");
    if (!Array.isArray(testCases) || testCases.length === 0) {
      throw new Error("No test cases provided to write");
    }

    const headers = [
      "Test Case ID",
      "Module",
      "Priority",
      "Test Case Description",
      "Preconditions",
      "Test Steps",
      "Expected Results",
      "Test Type",
    ];

    const lines: string[] = [];
    lines.push(headers.map(csvEscape).join(","));
    for (const tc of testCases) {
      const row = [
        csvEscape(tc.test_case_id),
        csvEscape(tc.module),
        csvEscape(tc.priority),
        csvEscape(tc.test_case_description),
        csvEscape(tc.preconditions.join("\n")),
        csvEscape(tc.test_steps.join("\n")),
        csvEscape(tc.expected_results),
        csvEscape(tc.test_type),
      ].join(",");
      lines.push(row);
    }

    const outDir = path.resolve(process.cwd(), "test-outputs");
    const filePath = path.join(outDir, `${specId}-test-cases.csv`);

    console.log(`📁 [CSV Tool] Ensuring directory exists: ${outDir}`);
    await fs.mkdir(outDir, { recursive: true });

    console.log(
      `📝 [CSV Tool] Writing ${testCases.length} rows to ${filePath}`
    );
    await fs.writeFile(filePath, lines.join("\n"), "utf8");
    console.log("✅ [CSV Tool] CSV write successful");

    return { specId, filePath, headers, rowsWritten: testCases.length };
  },
});
