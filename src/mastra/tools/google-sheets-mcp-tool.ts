import { z } from 'zod';
import { createTool } from '@mastra/core/tools';
import { googleSheetsMCP } from '../mcp-config';

// Get the Google Sheets MCP tools and toolset
const googleSheetTools = await googleSheetsMCP.getTools().catch((error) => {
    console.warn('MCP Tools initialization failed:', error.message);
    return {};
});

// Convert tools object to array for easier processing
const googleSheetToolsArray = Array.isArray(googleSheetTools)
    ? googleSheetTools
    : Object.values(googleSheetTools || {}).filter(tool => tool && typeof tool === 'object');

const googleSheetsToolset = googleSheetsMCP.getToolsets ? await googleSheetsMCP.getToolsets().catch((error) => {
    console.warn('MCP Toolset initialization failed:', error.message);
    return {};
}) : {};

export const googleSheetsMCPTool = createTool({
    id: 'google-sheets-mcp',
    description: 'Direct integration with Google Sheets using MCP tools for comprehensive sheet operations',
    inputSchema: z.object({
        operation: z.enum(['create_sheet', 'append_data', 'update_data', 'read_data', 'find_sheet']).describe('The operation to perform'),
        specId: z.string().optional().describe('Stable identifier for the spec (used for sheet naming)'),
        sheetId: z.string().optional().describe('Existing sheet ID for operations'),
        data: z.any().optional().describe('Data to write/update in the sheet'),
        range: z.string().optional().describe('Sheet range for data operations (e.g., "TestCases!A1")'),
        query: z.string().optional().describe('Query for finding existing sheets'),
    }),
    outputSchema: z.object({
        success: z.boolean(),
        result: z.any(),
        sheetId: z.string().optional(),
        sheetUrl: z.string().optional(),
        message: z.string(),
    }),
    execute: async ({ context }) => {
        const { operation, specId, sheetId, data, range, query } = context;

        console.log(`🔧 Executing Google Sheets MCP operation: ${operation}`);

        try {
            // Validate that MCP tools are available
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

            let result: any = {};
            let selectedTool: any = null;

            switch (operation) {
                case 'create_sheet':
                    // Find tool for creating sheets
                    selectedTool = googleSheetToolsArray.find((tool: any) =>
                        tool.id?.toLowerCase().includes('create') ||
                        tool.id?.toLowerCase().includes('new') ||
                        tool.id?.toLowerCase().includes('spreadsheet')
                    );

                    if (!selectedTool) {
                        throw new Error('No sheet creation tool found');
                    }

                    const createParams = {
                        name: specId ? `${specId}-test-cases` : 'Test Cases',
                        description: `Test cases for specification: ${specId || 'unknown'}`,
                    };

                    result = await selectedTool.execute({ context: createParams });
                    break;

                case 'append_data':
                case 'update_data':
                    // Find tool for writing data
                    selectedTool = googleSheetToolsArray.find((tool: any) =>
                        tool.id?.toLowerCase().includes('append') ||
                        tool.id?.toLowerCase().includes('write') ||
                        tool.id?.toLowerCase().includes('update') ||
                        tool.id?.toLowerCase().includes('add')
                    );

                    if (!selectedTool) {
                        throw new Error('No data writing tool found');
                    }

                    if (!sheetId || !data) {
                        throw new Error('Sheet ID and data are required for data operations');
                    }

                    const writeParams = {
                        spreadsheetId: sheetId,
                        range: range || 'Sheet1!A1',
                        values: data,
                        valueInputOption: 'RAW',
                    };

                    result = await selectedTool.execute({ context: writeParams });
                    break;

                case 'read_data':
                    // Find tool for reading data
                    selectedTool = googleSheetToolsArray.find((tool: any) =>
                        tool.id?.toLowerCase().includes('read') ||
                        tool.id?.toLowerCase().includes('get') ||
                        tool.id?.toLowerCase().includes('fetch')
                    );

                    if (!selectedTool) {
                        throw new Error('No data reading tool found');
                    }

                    if (!sheetId) {
                        throw new Error('Sheet ID is required for read operations');
                    }

                    const readParams = {
                        spreadsheetId: sheetId,
                        range: range || 'Sheet1!A1:Z1000',
                    };

                    result = await selectedTool.execute({ context: readParams });
                    break;

                case 'find_sheet':
                    // Find tool for searching sheets
                    selectedTool = googleSheetToolsArray.find((tool: any) =>
                        tool.id?.toLowerCase().includes('find') ||
                        tool.id?.toLowerCase().includes('search') ||
                        tool.id?.toLowerCase().includes('list')
                    );

                    if (!selectedTool) {
                        throw new Error('No sheet search tool found');
                    }

                    const searchParams = {
                        query: query || specId || '',
                    };

                    result = await selectedTool.execute({ context: searchParams });
                    break;

                default:
                    throw new Error(`Unsupported operation: ${operation}`);
            }

            console.log(`✅ MCP operation completed: ${operation}`);

            return {
                success: true,
                result,
                sheetId: result?.spreadsheetId || result?.id || sheetId,
                sheetUrl: result?.spreadsheetUrl || result?.url,
                message: `Successfully executed ${operation}`,
            };

        } catch (error: any) {
            console.error(`❌ MCP operation failed: ${operation}`, error.message);
            throw new Error(`Failed to execute ${operation}: ${error.message}`);
        }
    },
});
