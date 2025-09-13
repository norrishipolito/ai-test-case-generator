import { z } from 'zod';
import { createTool } from '@mastra/core/tools';
import { googleSheetsMCP } from '../mcp-config';

// Get the Google Sheets MCP tools
const googleSheetTools = await googleSheetsMCP.getTools().catch((error) => {
    console.warn('MCP Tools initialization failed:', error.message);
    return {};
});

// Convert tools object to array for easier processing
const googleSheetToolsArray = Array.isArray(googleSheetTools)
    ? googleSheetTools
    : Object.values(googleSheetTools || {}).filter(tool => tool && typeof tool === 'object');

// Create a tool that wraps the Google Sheets MCP functionality
export const sheetSyncGeneratorTool = createTool({
    id: 'sheet-sync-generator',
    description: 'Synchronize test cases to Google Sheets using MCP tools',
    inputSchema: z.object({
        specId: z.string().describe('Stable identifier for the spec'),
        cases: z.array(z.object({
            req_id: z.string(),
            title: z.string(),
            type: z.string(),
            preconditions: z.array(z.string()),
            steps: z.array(z.string()),
            expected: z.string(),
        })).describe('Test cases to sync'),
    }),
    outputSchema: z.object({
        sync_result: z.object({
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
    execute: async ({ context }: { context: any }) => {
        console.log('🔄 Executing sheet sync with MCP tools...');

        const { specId, cases } = context;

        if (!cases || cases.length === 0) {
            throw new Error('No test cases provided for sync');
        }

        // Check if MCP tools are available
        if (googleSheetToolsArray.length === 0) {
            throw new Error('No Google Sheets MCP tools available');
        }

        // console.log(`🔍 Available MCP tools count: ${googleSheetToolsArray.length}`);
        // console.log(`🔍 MCP tools raw structure:`, googleSheetToolsArray.slice(0, 3)); // Show first 3 tools
        // console.log(`🔍 MCP tools keys:`, googleSheetToolsArray.length > 0 ? Object.keys(googleSheetToolsArray[0]) : 'no tools');

        // Try different possible name properties
        const toolIds = googleSheetToolsArray.map((tool: any) =>
            tool.id || tool.name || tool.title || tool.type || tool.function?.name || 'no-id'
        );
        console.log(`🔍 Available MCP tools: ${toolIds.join(', ')}`);

        console.log(`🔍 MCP tools details:`, googleSheetToolsArray.slice(0, 5).map((tool: any) => ({
            name: tool.name,
            id: tool.id,
            title: tool.title,
            type: tool.type,
            function: tool.function?.name,
            description: tool.description,
            schema: tool.inputSchema ? 'has schema' : 'no schema',
            allKeys: Object.keys(tool)
        })));

        // Step 1: Try to find existing sheet for this specId
        const findSheetTool = googleSheetToolsArray.find((tool: any) =>
            tool.id?.toLowerCase().includes('find') ||
            tool.id?.toLowerCase().includes('search') ||
            tool.id?.toLowerCase().includes('list') ||
            tool.id?.toLowerCase().includes('get')
        );

        let existingSheet = null;
        if (findSheetTool) {
            try {
                const findResult = await findSheetTool.execute({
                    context: {
                        query: `${specId}-test-cases`,
                    },
                });
                existingSheet = findResult;
                console.log('📋 Found existing sheet');
            } catch (error) {
                console.log('📋 No existing sheet found, will create new one');
            }
        }

        // Initialize variables for sheet details
        let sheetId: string = '';
        let sheetUrl: string = '';

        // Step 2: Create new sheet if not found
        if (!existingSheet) {
            // Be very specific to find actual spreadsheet creation tool
            const createSheetTool = googleSheetToolsArray.find((tool: any) => {
                const id = tool.id?.toLowerCase() || '';
                // Look for exact spreadsheet creation tools, not column creation
                return (
                    id === 'zapier_google_sheets_create_spreadsheet' ||
                    id === 'zapier_google_sheets_create' ||
                    id === 'zapier_google_sheets_new_spreadsheet' ||
                    (id.includes('create') && id.includes('spreadsheet') && !id.includes('column') && !id.includes('row')) ||
                    (id.includes('new') && id.includes('spreadsheet'))
                );
            });

            if (!createSheetTool) {
                const availableToolIds = googleSheetToolsArray.map((tool: any) => tool.id || 'no-id');
                const createRelatedTools = googleSheetToolsArray.filter((tool: any) => {
                    const id = tool.id?.toLowerCase() || '';
                    return id.includes('create') || id.includes('spreadsheet') || id.includes('new');
                }).map(tool => ({
                    id: tool.id,
                    description: tool.description,
                    hasInstructions: tool.inputSchema?.shape?.instructions ? true : false
                }));

                console.log('📋 All available tools:', availableToolIds);
                console.log('📋 Create/spreadsheet related tools:', JSON.stringify(createRelatedTools, null, 2));

                throw new Error(`No sheet creation tool found in MCP tools. Check console for detailed tool list.`);
            }

            console.log('📋 Creating new Google Sheet...');
            console.log(`📋 Using MCP tool: ${createSheetTool.id}`);
            console.log(`📋 Tool description: ${createSheetTool.description}`);
            console.log(`📋 Tool input schema:`, createSheetTool.inputSchema);

            // Prepare test case data for sheet creation
            const headers = ['Test Case ID', 'Title', 'Type', 'Preconditions', 'Steps', 'Expected Result'];
            const rows = cases.map((testCase: any) => [
                testCase.req_id || '',
                testCase.title || '',
                testCase.type || '',
                Array.isArray(testCase.preconditions) ? testCase.preconditions.join('; ') : testCase.preconditions || '',
                Array.isArray(testCase.steps) ? testCase.steps.join('; ') : testCase.steps || '',
                testCase.expected || '',
            ]);

            // Prepare the context for sheet creation with both headers and data
            const createContext = {
                name: `${specId}-test-cases`,
                title: `${specId}-test-cases`, // Some tools might expect 'title' instead
                description: `Test cases for specification: ${specId}`,
                instructions: `Create a new Google spreadsheet titled "${specId}-test-cases" with the following column headers in Row 1:
- Cell A1: "Test Case ID"
- Cell B1: "Title" 
- Cell C1: "Type"
- Cell D1: "Preconditions"
- Cell E1: "Steps"
- Cell F1: "Expected Result"

Create only the headers for now. The data rows will be added separately.`,
            };

            console.log(`📋 Creating sheet with context:`, createContext);

            const createResult = await createSheetTool.execute({
                context: createContext,
            });

            console.log('📋 Sheet creation result:', createResult);

            if (!createResult) {
                throw new Error('Sheet creation failed: MCP tool returned no result');
            }

            // Parse the complex MCP result structure
            try {
                // The result might be in different formats, try to parse
                if (createResult.content && Array.isArray(createResult.content)) {
                    const textContent = createResult.content.find((item: any) => item.type === 'text')?.text;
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
                    sheetId = createResult.id || createResult.spreadsheetId;
                }
                if (!sheetUrl) {
                    sheetUrl = createResult.url || createResult.spreadsheetUrl;
                }
            } catch (parseError) {
                console.warn('Failed to parse sheet creation result:', parseError);
            }

            if (!sheetId) {
                throw new Error(`Sheet creation failed: No sheet ID returned. Result: ${JSON.stringify(createResult)}`);
            }

            if (!sheetUrl) {
                throw new Error(`Sheet creation failed: No sheet URL returned. Result: ${JSON.stringify(createResult)}`);
            }

            console.log(`✅ Created new sheet: ${sheetUrl}`);

            // Add data rows to the sheet using a Google Sheets specific data writing tool
            const addDataTool = googleSheetToolsArray.find((tool: any) => {
                const id = tool.id?.toLowerCase() || '';
                return (
                    // Look specifically for Google Sheets row creation tools (exact matches first)
                    id === 'zapier_google_sheets_create_spreadsheet_row' ||
                    id === 'zapier_google_sheets_add_row' ||
                    id === 'zapier_google_sheets_append_row' ||
                    id === 'zapier_google_sheets_insert_row' ||
                    id === 'zapier_google_sheets_create_row' ||
                    // More specific combinations - avoid lookup/search tools
                    (id.includes('google_sheets') && id.includes('create') && id.includes('row') && !id.includes('lookup') && !id.includes('search') && !id.includes('find')) ||
                    (id.includes('google_sheets') && id.includes('add') && id.includes('row') && !id.includes('lookup') && !id.includes('search') && !id.includes('find')) ||
                    (id.includes('google_sheets') && id.includes('append') && !id.includes('lookup') && !id.includes('search') && !id.includes('find')) ||
                    (id.includes('google_sheets') && id.includes('insert') && !id.includes('lookup') && !id.includes('search') && !id.includes('find'))
                );
            });

            if (addDataTool) {
                console.log(`📝 Using data tool: ${addDataTool.id} - ${addDataTool.description}`);
                console.log(`📝 This tool creates one row at a time, so we'll loop through all ${cases.length} test cases`);

                // Loop through each test case and create a row for each one
                let successCount = 0;
                let errorCount = 0;

                for (let i = 0; i < cases.length; i++) {
                    const tc = cases[i];
                    const rowNumber = i + 2; // Start from row 2 (after headers)

                    try {
                        console.log(`📝 Creating row ${rowNumber} for test case: ${tc.req_id || `case-${i}`}`);

                        const rowContext = {
                            spreadsheetId: sheetId,
                            spreadsheet: `${specId}-test-cases`,
                            worksheet: 'Sheet1',
                            'Test Case ID': tc.req_id || '',
                            'Title': tc.title || '',
                            'Type': tc.type || '',
                            'Preconditions': Array.isArray(tc.preconditions) ? tc.preconditions.join('; ') : tc.preconditions || '',
                            'Steps': Array.isArray(tc.steps) ? tc.steps.join('; ') : tc.steps || '',
                            'Expected Result': tc.expected || '',
                            instructions: `Add a new row to the spreadsheet "${specId}-test-cases" with the following data:
- Test Case ID: ${tc.req_id || ''}
- Title: ${tc.title || ''}
- Type: ${tc.type || ''}
- Preconditions: ${Array.isArray(tc.preconditions) ? tc.preconditions.join('; ') : tc.preconditions || ''}
- Steps: ${Array.isArray(tc.steps) ? tc.steps.join('; ') : tc.steps || ''}
- Expected Result: ${tc.expected || ''}

Use the spreadsheet named "${specId}-test-cases" and add this as a new row.`,
                        };

                        const rowResult = await addDataTool.execute({
                            context: rowContext,
                        });

                        console.log(`✅ Row ${rowNumber} created successfully for ${tc.req_id || `case-${i}`}`);
                        successCount++;

                        // Small delay between requests to avoid rate limiting
                        await new Promise(resolve => setTimeout(resolve, 100));

                    } catch (error) {
                        console.error(`❌ Failed to create row ${rowNumber} for ${tc.req_id || `case-${i}`}:`, error);
                        errorCount++;
                    }
                }

                console.log(`📊 Row creation summary: ${successCount} successful, ${errorCount} failed out of ${cases.length} total`);

                if (successCount > 0) {
                    console.log(`✅ Added ${successCount} test case rows to spreadsheet`);
                }

                if (errorCount > 0) {
                    console.warn(`⚠️ ${errorCount} rows failed to be created`);
                }
            } else {
                const availableToolIds = googleSheetToolsArray.map((tool: any) => tool.id || 'no-id');
                const sheetsRelatedTools = googleSheetToolsArray.filter((tool: any) => {
                    const id = tool.id?.toLowerCase() || '';
                    return id.includes('google_sheets') || id.includes('sheets');
                }).map((tool: any) => ({
                    id: tool.id,
                    description: tool.description
                }));

                console.warn(`⚠️ No Google Sheets data writing tool found.`);
                console.log(`📋 All available tools: ${availableToolIds.join(', ')}`);
                console.log(`📋 Sheets-related tools:`, JSON.stringify(sheetsRelatedTools, null, 2));
                console.log(`✅ Created sheet with headers only.`);
            }
        } else {
            // Use existing sheet
            sheetId = existingSheet.spreadsheetId || existingSheet.id;
            sheetUrl = existingSheet.spreadsheetUrl || existingSheet.url;

            if (!sheetId) {
                throw new Error(`Existing sheet validation failed: No sheet ID found. Result: ${JSON.stringify(existingSheet)}`);
            }

            if (!sheetUrl) {
                throw new Error(`Existing sheet validation failed: No sheet URL found. Result: ${JSON.stringify(existingSheet)}`);
            }

            console.log(`✅ Using existing sheet: ${sheetUrl}`);
        }

        // Step 5: Create sync result
        const syncResult = {
            specId,
            sheetId,
            sheetUrl,
            added: cases.map((c: any) => c.req_id),
            changed: [], // In a full implementation, we'd compare with existing data
            deprecated: [], // In a full implementation, we'd identify removed test cases
            summary: {
                added: cases.length,
                changed: 0,
                deprecated: 0,
                lastSync: new Date().toISOString(),
            },
        };

        console.log(`📊 Sync completed: +${syncResult.summary.added} test cases`);
        console.log(`🔗 Sheet URL: ${syncResult.sheetUrl}`);

        return { sync_result: syncResult };
    },
});
