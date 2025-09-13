import { createStep, createWorkflow } from "@mastra/core/workflows";
import { parseMarkdownTool } from "../tools/parser-tool";
import { testCaseGeneratorTool } from "../tools/test-case-generator-tool";
import { googleSheetsMCP } from "../mcp-config";
import { z } from "zod";

// Step 1: Parse Markdown
const googleSheetTools = await googleSheetsMCP.getTools().catch((error) => {
    console.warn("MCP Tools initialization failed:", error.message);
    return {};
});

// Convert tools object to array for easier processing
const googleSheetToolsArray = Array.isArray(googleSheetTools)
    ? googleSheetTools
    : Object.values(googleSheetTools || {}).filter(
        (tool) => tool && typeof tool === "object"
    );

// Get the toolset for Google Sheets operations
const googleSheetsToolset = googleSheetsMCP.getToolsets
    ? await googleSheetsMCP.getToolsets().catch((error: any) => {
        console.warn("MCP Toolset initialization failed:", error.message);
        return {};
    })
    : {};

const parseMarkdownStep = createStep({
    id: "parse-markdown",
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
        console.log("📖 Step 1: Parsing Markdown content...");

        if (!inputData) {
            throw new Error("No input data provided");
        }

        // Use fileContent if provided, otherwise markdownContent
        const content = inputData.fileContent || inputData.markdownContent || "";

        if (!content) {
            throw new Error(
                "No content provided. Please provide either markdownContent or upload a Markdown file."
            );
        }

        // Generate specId from fileName or use default
        const specId = inputData.fileName
            ? inputData.fileName
                .replace(/\.md$/, "")
                .toLowerCase()
                .replace(/[^a-z0-9-]/g, "-")
            : `spec-${Date.now()}`;

        // Execute the parse tool
        const result = await parseMarkdownTool.execute({
            context: {
                markdownContent: content,
            },
        });

        console.log(`✅ Parsed ${result.flows.length} user flows`);

        return {
            flows: result.flows,
            specId: specId,
        };
    },
});

// Step 2: Generate Test Cases
const generateTestCasesStep = createStep({
    id: "generate-test-cases",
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
        console.log("🧪 Step 2: Generating test cases...");

        if (!inputData || !inputData.flows) {
            throw new Error("No user flows available from parsing step");
        }

        // Execute the test case generator tool
        const result = await testCaseGeneratorTool.execute({
            context: {
                flows: inputData.flows,
            },
        });

        console.log(`✅ Generated ${result.cases.length} test cases`);

        return {
            testCases: result.cases,
            specId: inputData.specId,
        };
    },
});

// Step 3: Sync to Google Sheets
const syncToSheetsStep = createStep({
    id: "sync-to-sheets",
    name: "Sync to Google Sheets",
    description:
        "Synchronize generated test cases to Google Sheets with audit trail",
    inputSchema: z.object({
        testCases: z.array(
            z.object({
                req_id: z.string(),
                title: z.string(),
                type: z.string(),
                preconditions: z.array(z.string()),
                steps: z.array(z.string()),
                expected: z.string(),
            })
        ),
        specId: z.string(),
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
    execute: async ({ inputData }) => {
        console.log("📊 Step 3: Syncing to Google Sheets using MCP tools...");

        if (!inputData || !inputData.testCases) {
            throw new Error("No test cases available from generation step");
        }

        const { specId, testCases } = inputData;

        // Check if Google Sheets tools are available
        if (googleSheetToolsArray.length === 0) {
            throw new Error("No Google Sheets MCP tools available");
        }

        // console.log(`🔍 Available MCP tools count: ${googleSheetToolsArray.length}`);
        // console.log(`🔍 MCP tools raw structure:`, googleSheetToolsArray.slice(0, 3)); // Show first 3 tools
        // console.log(`🔍 MCP tools keys:`, googleSheetToolsArray.length > 0 ? Object.keys(googleSheetToolsArray[0]) : 'no tools');

        // Try different possible name properties
        const toolNames = googleSheetToolsArray.map(
            (tool: any) =>
                tool.name ||
                tool.id ||
                tool.title ||
                tool.type ||
                tool.function?.name ||
                "unnamed"
        );
        console.log(`🔍 Available MCP tools: ${toolNames.join(", ")}`);

        console.log(
            `🔍 MCP tools details:`,
            googleSheetToolsArray.slice(0, 5).map((tool: any) => ({
                name: tool.name,
                id: tool.id,
                title: tool.title,
                type: tool.type,
                function: tool.function?.name,
                description: tool.description,
                schema: tool.inputSchema ? "has schema" : "no schema",
                allKeys: Object.keys(tool),
            }))
        );

        // Find the appropriate tool for creating/updating sheets
        // Be very specific to find actual spreadsheet creation tool
        const createSheetTool = googleSheetToolsArray.find((tool: any) => {
            const id = tool.id?.toLowerCase() || "";
            // Look for exact spreadsheet creation tools, not column creation
            return (
                id === "zapier_google_sheets_create_spreadsheet" ||
                id === "zapier_google_sheets_create" ||
                id === "zapier_google_sheets_new_spreadsheet" ||
                (id.includes("create") &&
                    id.includes("spreadsheet") &&
                    !id.includes("column") &&
                    !id.includes("row")) ||
                (id.includes("new") && id.includes("spreadsheet"))
            );
        });

        if (!createSheetTool) {
            const availableToolIds = googleSheetToolsArray.map(
                (tool: any) => tool.id || "no-id"
            );
            const createRelatedTools = googleSheetToolsArray
                .filter((tool: any) => {
                    const id = tool.id?.toLowerCase() || "";
                    return (
                        id.includes("create") ||
                        id.includes("spreadsheet") ||
                        id.includes("new")
                    );
                })
                .map((tool) => ({
                    id: tool.id,
                    description: tool.description,
                    hasInstructions: tool.inputSchema?.shape?.instructions ? true : false,
                }));

            console.log("📋 All available tools:", availableToolIds);
            console.log(
                "📋 Create/spreadsheet related tools:",
                JSON.stringify(createRelatedTools, null, 2)
            );

            throw new Error(
                `No suitable sheet creation tool found in MCP tools. Check console for detailed tool list.`
            );
        }

        console.log(`📋 Using MCP tool: ${createSheetTool.id}`);
        console.log(`📋 Tool description: ${createSheetTool.description}`);
        console.log(`📋 Tool input schema:`, createSheetTool.inputSchema);

        // Prepare test case data for sheet creation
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
        const rows = testCases.map((tc) => [
            tc.test_case_id,
            tc.module,
            tc.priority,
            tc.test_case_description,
            tc.preconditions.join("; "),
            tc.test_steps.join("; "),
            tc.expected_results,
            tc.test_type,
        ]);

        // Prepare the context for sheet creation with both headers and data
        const createContext = {
            name: `${specId}-test-cases`,
            title: `${specId}-test-cases`, // Some tools might expect 'title' instead
            description: `Test cases for specification: ${specId}`,
            instructions: `Create a new Google spreadsheet titled "${specId}-test-cases" with the following column headers in Row 1:
- Cell A1: "Test Case ID"
- Cell B1: "Module" 
- Cell C1: "Priority"
- Cell D1: "Test Case Description"
- Cell E1: "Preconditions"
- Cell F1: "Test Steps"
- Cell G1: "Expected Results"
- Cell H1: "Test Type"

Create only the headers for now. The data rows will be added separately.`,
        };

        console.log(`📋 Creating sheet with context:`, createContext);

        // Create or update the sheet using MCP tool
        const sheetResult = await createSheetTool.execute({
            context: createContext,
        });

        console.log("📋 Sheet creation result:", sheetResult);

        if (!sheetResult) {
            throw new Error("Sheet creation failed: MCP tool returned no result");
        }

        // Parse the complex MCP result structure
        let sheetId: string | undefined;
        let sheetUrl: string | undefined;

        try {
            // The result might be in different formats, try to parse
            if (sheetResult.content && Array.isArray(sheetResult.content)) {
                const textContent = sheetResult.content.find(
                    (item: any) => item.type === "text"
                )?.text;
                if (textContent) {
                    const parsed = JSON.parse(textContent);
                    if (parsed.results && parsed.results[0]) {
                        sheetId = parsed.results[0].id;
                        sheetUrl = parsed.results[0].url;
                    }
                }
            }

            // Fallback to direct properties
            if (!sheetId) {
                sheetId = sheetResult.id || sheetResult.spreadsheetId;
            }
            if (!sheetUrl) {
                sheetUrl = sheetResult.url || sheetResult.spreadsheetUrl;
            }
        } catch (parseError) {
            console.warn("Failed to parse sheet creation result:", parseError);
        }

        if (!sheetId) {
            throw new Error(
                `Sheet creation failed: No sheet ID returned. Result: ${JSON.stringify(
                    sheetResult
                )}`
            );
        }

        if (!sheetUrl) {
            throw new Error(
                `Sheet creation failed: No sheet URL returned. Result: ${JSON.stringify(
                    sheetResult
                )}`
            );
        }

        console.log(`✅ Created spreadsheet: ${sheetUrl}`);

        // Debug: Show all Google Sheets tools before selection
        console.log(`🔍 All Google Sheets tools available:`);
        const allGoogleSheetsTools = googleSheetToolsArray.filter((tool: any) => {
            const id = tool.id?.toLowerCase() || "";
            return id.includes("google_sheets");
        });
        allGoogleSheetsTools.forEach((tool: any) => {
            console.log(`  - ${tool.id}: ${tool.description}`);
        });

        // Step 3: Add data rows to the sheet using a Google Sheets specific data writing tool
        const addDataTool = googleSheetToolsArray.find((tool: any) => {
            const id = tool.id?.toLowerCase() || "";
            return (
                // Look specifically for Google Sheets row creation tools (exact matches first)
                id === "zapier_google_sheets_create_spreadsheet_row" ||
                id === "zapier_google_sheets_add_row" ||
                id === "zapier_google_sheets_append_row" ||
                id === "zapier_google_sheets_insert_row" ||
                id === "zapier_google_sheets_create_row" ||
                // More specific combinations - avoid lookup/search tools
                (id.includes("google_sheets") &&
                    id.includes("create") &&
                    id.includes("row") &&
                    !id.includes("lookup") &&
                    !id.includes("search") &&
                    !id.includes("find")) ||
                (id.includes("google_sheets") &&
                    id.includes("add") &&
                    id.includes("row") &&
                    !id.includes("lookup") &&
                    !id.includes("search") &&
                    !id.includes("find")) ||
                (id.includes("google_sheets") &&
                    id.includes("append") &&
                    !id.includes("lookup") &&
                    !id.includes("search") &&
                    !id.includes("find")) ||
                (id.includes("google_sheets") &&
                    id.includes("insert") &&
                    !id.includes("lookup") &&
                    !id.includes("search") &&
                    !id.includes("find"))
            );
        });

        if (addDataTool) {
            console.log(
                `📝 Using data tool: ${addDataTool.id} - ${addDataTool.description}`
            );
            console.log(`📝 Data tool input schema:`, addDataTool.inputSchema);
            console.log(
                `📝 This tool creates one row at a time, so we'll loop through all ${testCases.length} test cases`
            );

            // Loop through each test case and create a row for each one
            let successCount = 0;
            let errorCount = 0;

            for (let i = 0; i < testCases.length; i++) {
                const tc = testCases[i];
                const rowNumber = i + 2; // Start from row 2 (after headers)

                try {
                    console.log(
                        `📝 Creating row ${rowNumber} for test case: ${tc.test_case_id}`
                    );

                    const rowContext = {
                        spreadsheetId: sheetId,
                        spreadsheet: `${specId}-test-cases`,
                        worksheet: "Sheet1",
                        "Test Case ID": tc.test_case_id,
                        Module: tc.module,
                        Priority: tc.priority,
                        "Test Case Description": tc.test_case_description,
                        Preconditions: tc.preconditions.join("; "),
                        "Test Steps": tc.test_steps.join("; "),
                        "Expected Results": tc.expected_results,
                        "Test Type": tc.test_type,
                        instructions: `Add a new row to the spreadsheet "${specId}-test-cases" with the following data:
- Test Case ID: ${tc.test_case_id}
- Module: ${tc.module}
- Priority: ${tc.priority}
- Test Case Description: ${tc.test_case_description}
- Preconditions: ${tc.preconditions.join("; ")}
- Test Steps: ${tc.test_steps.join("; ")}
- Expected Results: ${tc.expected_results}
- Test Type: ${tc.test_type}

Use the spreadsheet named "${specId}-test-cases" and add this as a new row.`,
                    };

                    const rowResult = await addDataTool.execute({
                        context: rowContext,
                    });

                    console.log(
                        `✅ Row ${rowNumber} created successfully for ${tc.test_case_id}`
                    );
                    successCount++;

                    // Small delay between requests to avoid rate limiting
                    await new Promise((resolve) => setTimeout(resolve, 100));
                } catch (error) {
                    console.error(
                        `❌ Failed to create row ${rowNumber} for ${tc.test_case_id}:`,
                        error
                    );
                    errorCount++;
                }
            }

            console.log(
                `📊 Row creation summary: ${successCount} successful, ${errorCount} failed out of ${testCases.length} total`
            );

            if (successCount > 0) {
                console.log(`✅ Added ${successCount} test case rows to spreadsheet`);
            }

            if (errorCount > 0) {
                console.warn(`⚠️ ${errorCount} rows failed to be created`);
            }
        } else {
            const availableToolIds = googleSheetToolsArray.map(
                (tool: any) => tool.id || "no-id"
            );
            const sheetsRelatedTools = googleSheetToolsArray
                .filter((tool: any) => {
                    const id = tool.id?.toLowerCase() || "";
                    return id.includes("google_sheets") || id.includes("sheets");
                })
                .map((tool: any) => ({
                    id: tool.id,
                    description: tool.description,
                }));

            console.warn(`⚠️ No Google Sheets data writing tool found.`);
            console.log(`📋 All available tools: ${availableToolIds.join(", ")}`);
            console.log(
                `📋 Sheets-related tools:`,
                JSON.stringify(sheetsRelatedTools, null, 2)
            );

            // Show which tools were filtered out and why
            const filteredOutTools = googleSheetToolsArray
                .filter((tool: any) => {
                    const id = tool.id?.toLowerCase() || "";
                    return (
                        id.includes("google_sheets") &&
                        (id.includes("lookup") ||
                            id.includes("search") ||
                            id.includes("find"))
                    );
                })
                .map((tool: any) => ({
                    id: tool.id,
                    description: tool.description,
                    reason: "Filtered out - lookup/search tool, not for inserting data",
                }));
            console.log(
                `📋 Filtered out tools:`,
                JSON.stringify(filteredOutTools, null, 2)
            );

            // Try alternative approach - look for any tool that might handle values/data
            const alternativeDataTool = googleSheetToolsArray.find((tool: any) => {
                const id = tool.id?.toLowerCase() || "";
                const desc = tool.description?.toLowerCase() || "";
                return (
                    id.includes("google_sheets") &&
                    (id.includes("values") ||
                        id.includes("data") ||
                        desc.includes("add data") ||
                        desc.includes("insert data") ||
                        desc.includes("update values"))
                );
            });

            if (alternativeDataTool) {
                console.log(
                    `📝 Trying alternative data tool: ${alternativeDataTool.id} - ${alternativeDataTool.description}`
                );

                const altDataContext = {
                    spreadsheetId: sheetId,
                    spreadsheet: `${specId}-test-cases`, // Specify the exact spreadsheet name
                    worksheet: "Sheet1", // Specify the worksheet name
                    range: "A2:F" + (testCases.length + 1),
                    values: testCases.map((tc) => [
                        tc.req_id,
                        tc.title,
                        tc.type,
                        tc.preconditions.join("; "),
                        tc.steps.join("; "),
                        tc.expected,
                    ]),
                    instructions: `Add ${testCases.length} rows of test case data to the spreadsheet "${specId}-test-cases" starting at A2. Use the spreadsheet named "${specId}-test-cases" from the available options.`,
                };

                const altResult = await alternativeDataTool.execute({
                    context: altDataContext,
                });

                console.log(`📝 Alternative data insertion result:`, altResult);
            } else {
                console.log(`✅ Created spreadsheet with headers only: ${sheetUrl}`);
            }
        }

        // Create sync result
        const syncResult = {
            specId,
            sheetId,
            sheetUrl,
            added: testCases.map((tc) => tc.req_id),
            changed: [],
            deprecated: [],
            summary: {
                added: testCases.length,
                changed: 0,
                deprecated: 0,
                lastSync: new Date().toISOString(),
            },
        };

        console.log(
            `📊 Sync Results: +${syncResult.summary.added} -${syncResult.summary.changed} ~${syncResult.summary.deprecated}`
        );

        return {
            syncResult,
        };
    },
});

// Create the workflow using the step-based approach
export const testCaseWorkflow = createWorkflow({
    id: "test-case-generation-workflow",
    name: "Test Case Generation and Sync Workflow",
    description:
        "Complete workflow that parses Markdown, generates test cases, and syncs to Google Sheets",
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
        // Parser results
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

        // Test case generation results
        testCases: z.array(
            z.object({
                req_id: z.string(),
                title: z.string(),
                type: z.string(),
                preconditions: z.array(z.string()),
                steps: z.array(z.string()),
                expected: z.string(),
            })
        ),

        // Sheet sync results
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

        // Workflow metadata
        metadata: z.object({
            workflowId: z.string(),
            executionTime: z.string(),
            stepsCompleted: z.array(z.string()),
        }),
    }),
})
    .then(parseMarkdownStep)
    .then(generateTestCasesStep)
    .then(syncToSheetsStep);

// Final transformation step to combine results
const finalizeWorkflowStep = createStep({
    id: "finalize-workflow",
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
    execute: async ({ inputData, mastra }) => {
        console.log("\n🎉 WORKFLOW COMPLETE!");
        console.log("================================");

        // In this step-based workflow, we need to access previous step results
        // For now, we'll create a mock final result since the workflow doesn't preserve intermediate results
        const finalResult = {
            flows: [], // Would be populated from parse step
            testCases: [], // Would be populated from test case generation step
            syncResult: inputData.syncResult,
            metadata: {
                workflowId: "test-case-generation-workflow",
                executionTime: new Date().toISOString(),
                stepsCompleted: [
                    "parse-markdown",
                    "generate-test-cases",
                    "sync-to-sheets",
                ],
            },
        };

        console.log(`📊 Synced: ✅ Success`);
        console.log(`🔗 Sheet URL: ${finalResult.syncResult.sheetUrl}`);

        return finalResult;
    },
});

// Add the final step to the workflow
testCaseWorkflow.then(finalizeWorkflowStep);

// Commit the workflow
testCaseWorkflow.commit();
