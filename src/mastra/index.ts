import "dotenv/config";
import { Mastra } from "@mastra/core/mastra";
import { PinoLogger } from "@mastra/loggers";
import { LibSQLStore } from "@mastra/libsql";
import { weatherWorkflow } from "./workflows/weather-workflow";
import { testCaseWorkflow } from "./workflows/test-case-workflow";
import { weatherAgent } from "./agents/weather-agent";
import { parserAgent } from "./agents/parser-agent";
import { testCaseGeneratorAgent } from "./agents/test-case-generator-agent";
import { sheetSyncGeneratorAgent } from "./agents/sheet-sync-generator-agent";
import { testCaseGoogleWorkflow } from "./workflows/test-case-google-workflow";
import { testCaseCsvWorkflow } from "./workflows/test-case-csv-workflow";
import { sheetSyncGoogleAgent } from "./agents/sheet-sync-google-agent";

export const mastra = new Mastra({
  workflows: {
    weatherWorkflow,
    testCaseWorkflow,
    testCaseGoogleWorkflow,
    testCaseCsvWorkflow,
  },
  agents: {
    weatherAgent,
    parserAgent,
    testCaseGeneratorAgent,
    sheetSyncGeneratorAgent,
    sheetSyncGoogleAgent,
  },
  storage: new LibSQLStore({
    // stores telemetry, evals, ... into memory storage, if it needs to persist, change to file:../mastra.db
    url: ":memory:",
  }),
  logger: new PinoLogger({
    name: "Mastra",
    level: "info",
  }),
});
