import { createStep, createWorkflow } from "@mastra/core/workflows";
import { z } from "zod";
import { parseMarkdownTool } from "../tools/parser-tool";
import { testCaseGeneratorTool } from "../tools/test-case-generator-tool";
import { sheetSyncGoogleApiTool } from "../tools/google-sheets-api-tool";

// Step 1: Parse Markdown (same as existing workflow)
const parseMarkdownStep = createStep({
  id: "parse-markdown-google",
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
    folderId: z.string().optional(),
    shareWithEmails: z.array(z.string()).optional(),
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
    folderId: z.string().optional(),
    shareWithEmails: z.array(z.string()).optional(),
  }),
  execute: async ({ inputData }) => {
    console.log("📖 [Google WF] Step 1: Parsing Markdown content...");
    if (!inputData) throw new Error("No input data provided");
    const content = inputData.fileContent || inputData.markdownContent || "";
    if (!content)
      throw new Error(
        "No content provided. Provide markdownContent or upload a Markdown file."
      );

    const specId = inputData.fileName
      ? inputData.fileName
          .replace(/\.md$/, "")
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, "-")
      : `spec-${Date.now()}`;

    const result = await parseMarkdownTool.execute({
      context: { markdownContent: content },
    });
    console.log(`✅ Parsed ${result.flows.length} user flows`);
    const resolvedFolderId = inputData.folderId || process.env.FOLDER_ID;
    if (resolvedFolderId) {
      console.log(`📁 [Google WF] Using folderId: ${resolvedFolderId}`);
    } else {
      console.log(
        "📁 [Google WF] No folderId provided; file will be created in Drive root"
      );
    }
    return {
      flows: result.flows,
      specId,
      folderId: resolvedFolderId,
      shareWithEmails: inputData.shareWithEmails,
    };
  },
});

// Step 2: Generate Test Cases (same as existing workflow)
const generateTestCasesStep = createStep({
  id: "generate-test-cases-google",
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
    folderId: z.string().optional(),
    shareWithEmails: z.array(z.string()).optional(),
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
    folderId: z.string().optional(),
    shareWithEmails: z.array(z.string()).optional(),
  }),
  execute: async ({ inputData }) => {
    console.log("🧪 [Google WF] Step 2: Generating test cases...");
    if (!inputData || !inputData.flows)
      throw new Error("No user flows available from parsing step");
    const result = await testCaseGeneratorTool.execute({
      context: { flows: inputData.flows },
    });
    console.log(`✅ Generated ${result.cases.length} test cases`);
    return {
      testCases: result.cases,
      specId: inputData.specId,
      folderId: inputData.folderId,
      shareWithEmails: inputData.shareWithEmails,
    };
  },
});

// Step 3: Sync via Google Agent (uses the agent instead of MCP step)
const syncWithGoogleAgentStep = createStep({
  id: "sync-with-google-agent",
  name: "Sync to Google Sheets via Agent",
  description:
    "Use the Sheet Sync Google Agent to sync test cases via Google APIs",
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
    folderId: z.string().optional(),
    shareWithEmails: z.array(z.string()).optional(),
  }),
  outputSchema: z.object({
    syncResult: z.object({
      specId: z.string(),
      sheetId: z.string(),
      sheetUrl: z.string(),
      added: z.array(z.string()),
      changed: z.array(z.string()),
      deprecated: z.array(z.string()),
      summary: z.object({
        added: z.number(),
        changed: z.number(),
        deprecated: z.number(),
        lastSync: z.string(),
      }),
    }),
  }),
  execute: async ({ inputData, mastra }) => {
    console.log(
      "📊 [Google WF] Step 3: Syncing via Sheet Sync Google Agent..."
    );
    if (!inputData || !inputData.testCases)
      throw new Error("No test cases available from generation step");

    const agent = mastra?.getAgent("sheetSyncGoogleAgent");
    if (!agent)
      throw new Error(
        "sheetSyncGoogleAgent not found. Ensure it is registered."
      );

    // Map generator output to the tool's expected shape
    const payload = {
      specId: inputData.specId,
      cases: inputData.testCases.map((tc) => ({
        req_id: tc.test_case_id,
        title: tc.test_case_description,
        type: tc.test_type,
        preconditions: tc.preconditions,
        steps: tc.test_steps,
        expected: tc.expected_results,
      })),
      folderId: inputData.folderId || process.env.FOLDER_ID,
      shareWithEmails: inputData.shareWithEmails,
    };

    // Optional debug path: force direct tool execution to guarantee logs
    const forceDirect = String(
      process.env.SHEETS_FORCE_DIRECT || ""
    ).toLowerCase();
    if (forceDirect === "1" || forceDirect === "true") {
      console.log(
        "🧰 [Google WF] SHEETS_FORCE_DIRECT enabled — invoking tool directly"
      );
      const direct = await sheetSyncGoogleApiTool.execute({ context: payload });
      return { syncResult: direct.sync_result };
    }

    const instruction = `You MUST call the tool sheet-sync-google-api exactly once with the JSON below and return ONLY the tool's JSON result. Do not fabricate results.\n\n${JSON.stringify(
      payload,
      null,
      2
    )}`;

    const response = await agent.stream([
      { role: "user", content: instruction },
    ]);

    let fullText = "";
    for await (const chunk of response.textStream) {
      process.stdout.write(chunk);
      fullText += chunk;
    }

    const cleaned = fullText.replace(/```json|```/g, "").trim();
    let parsed: any;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      console.error("❌ Failed to parse agent JSON response:", e);
      console.error("Raw response:", fullText);
      throw new Error(
        "Agent did not return valid JSON. Check logs for details."
      );
    }

    if (!parsed?.sync_result) {
      console.error("❌ Agent JSON missing sync_result:", parsed);
      throw new Error("Agent response missing sync_result");
    }

    return { syncResult: parsed.sync_result };
  },
});

// Create the workflow using the step-based approach, swapping the sync step for the agent
const testCaseGoogleWorkflow = createWorkflow({
  id: "test-case-google-workflow",
  name: "Test Case Generation and Google API Sync Workflow",
  description:
    "Parses Markdown, generates test cases, then syncs to Google Sheets via Agent/Google APIs",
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
      .describe("Stable spec identifier (auto-generated if not provided)"),
    folderId: z
      .string()
      .optional()
      .describe("Optional Drive folder ID for the sheet"),
    shareWithEmails: z
      .array(z.string())
      .optional()
      .describe("Optional collaborator emails to grant writer access"),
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
    syncResult: z.object({
      specId: z.string(),
      sheetId: z.string(),
      sheetUrl: z.string(),
      added: z.array(z.string()),
      changed: z.array(z.string()),
      deprecated: z.array(z.string()),
      summary: z.object({
        added: z.number(),
        changed: z.number(),
        deprecated: z.number(),
        lastSync: z.string(),
      }),
    }),
    metadata: z.object({
      workflowId: z.string(),
      executionTime: z.string(),
      stepsCompleted: z.array(z.string()),
    }),
  }),
})
  .then(parseMarkdownStep)
  .then(generateTestCasesStep)
  .then(syncWithGoogleAgentStep);

// Finalize
const finalizeWorkflowStep = createStep({
  id: "finalize-google-workflow",
  name: "Finalize Workflow Results",
  description: "Combine all workflow results into final output",
  inputSchema: z.object({
    syncResult: z.object({
      specId: z.string(),
      sheetId: z.string(),
      sheetUrl: z.string(),
      added: z.array(z.string()),
      changed: z.array(z.string()),
      deprecated: z.array(z.string()),
      summary: z.object({
        added: z.number(),
        changed: z.number(),
        deprecated: z.number(),
        lastSync: z.string(),
      }),
    }),
  }),
  outputSchema: z.object({
    flows: z.array(z.any()),
    testCases: z.array(z.any()),
    syncResult: z.any(),
    metadata: z.object({
      workflowId: z.string(),
      executionTime: z.string(),
      stepsCompleted: z.array(z.string()),
    }),
  }),
  execute: async ({ inputData }) => {
    console.log("\n🎉 [Google WF] WORKFLOW COMPLETE!");
    console.log("================================");
    const finalResult = {
      flows: [],
      testCases: [],
      syncResult: inputData.syncResult,
      metadata: {
        workflowId: "test-case-google-workflow",
        executionTime: new Date().toISOString(),
        stepsCompleted: [
          "parse-markdown-google",
          "generate-test-cases-google",
          "sync-with-google-agent",
        ],
      },
    };
    console.log(`📊 Synced: ✅ Success`);
    console.log(`🔗 Sheet URL: ${finalResult.syncResult.sheetUrl}`);
    return finalResult;
  },
});

testCaseGoogleWorkflow.then(finalizeWorkflowStep);
testCaseGoogleWorkflow.commit();

export { testCaseGoogleWorkflow };
