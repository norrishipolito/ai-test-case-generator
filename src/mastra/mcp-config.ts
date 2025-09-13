import { z } from 'zod';
import { MCPClient } from '@mastra/mcp';

// Validate environment variables
// Google Sheets MCP server configuration

const googleSheetsServer: any = {
    url: new URL(process.env.ZAPIER_MCP_URL || "https://mcp.zapier.com/api/mcp/s/MzQ1YTZkY2YtNWY4YS00NGFhLTkxZGQtYTIzYzRjODYwMmVjOjY4MWJlODFlLWFiOGQtNDM1OC1iOTNkLWEyOTgyOWZlYjg3NQ==/mcp"),
};

// Create MCP client for Google Sheets operations
export const googleSheetsMCP = new MCPClient({
    servers: { zapier: googleSheetsServer },
});
