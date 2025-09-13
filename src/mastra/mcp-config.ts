import { z } from 'zod';
import { MCPClient } from '@mastra/mcp';

// Validate environment variables
// Google Sheets MCP server configuration

const googleSheetsServer: any = {
    url: new URL(process.env.ZAPIER_MCP_URL || ""),
};

// Create MCP client for Google Sheets operations
export const googleSheetsMCP = new MCPClient({
    servers: { zapier: googleSheetsServer },
});
