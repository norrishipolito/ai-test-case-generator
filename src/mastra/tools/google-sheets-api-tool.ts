import { z } from "zod";
import { createTool } from "@mastra/core/tools";
import { google } from "googleapis";

type SyncInput = {
  specId: string;
  cases: Array<{
    req_id: string;
    title: string;
    type: string;
    preconditions: string[];
    steps: string[];
    expected: string;
  }>;
  folderId?: string; // Optional Drive folder to place spreadsheet
  shareWithEmails?: string[]; // Optional emails to share the sheet with (writer access)
};

type SyncOutput = {
  sync_result: {
    specId: string;
    sheetId: string;
    sheetUrl: string;
    added: string[];
    changed: string[];
    deprecated: string[];
    summary: {
      added: number;
      changed: number;
      deprecated: number;
      lastSync: string;
    };
  };
};

async function getGoogleClients() {
  // Use Application Default Credentials or GOOGLE_APPLICATION_CREDENTIALS
  // Scopes for Sheets read/write and Drive file management/share
  const auth = new google.auth.GoogleAuth({
    scopes: [
      "https://www.googleapis.com/auth/spreadsheets",
      "https://www.googleapis.com/auth/drive",
    ],
  });

  const authClient = await auth.getClient();
  const sheets = google.sheets({ version: "v4", auth: authClient });
  const drive = google.drive({ version: "v3", auth: authClient });
  return { sheets, drive };
}

async function findSpreadsheetByName(
  drive: any,
  name: string,
  folderId?: string
) {
  // Search by exact name and spreadsheet mime type, not trashed
  const qParts = [
    `name = '${name.replace(/'/g, "'")}'`,
    "mimeType = 'application/vnd.google-apps.spreadsheet'",
    "trashed = false",
  ];
  if (folderId) {
    qParts.push(`'${folderId}' in parents`);
  }
  const q = qParts.join(" and ");

  const res = await drive.files.list({
    q,
    fields: "files(id, name, webViewLink, parents)",
    pageSize: 1,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });
  const file = res.data.files?.[0];
  if (file) {
    return { id: file.id as string, url: file.webViewLink as string };
  }
  return null;
}

async function getFolderInfo(drive: any, folderId: string) {
  try {
    const res = await drive.files.get({
      fileId: folderId,
      fields: "id, name, mimeType, parents, driveId, webViewLink, permissions",
      supportsAllDrives: true,
    });
    return res.data;
  } catch (err: any) {
    console.warn(
      `⚠️ [SheetsAPI] Unable to read folder ${folderId}:`,
      err?.message || err
    );
    return null;
  }
}

async function createSpreadsheet(
  sheets: any,
  drive: any,
  title: string,
  headers: string[],
  options: { folderId?: string; shareWithEmails?: string[] }
) {
  // Prefer creating inside target folder directly via Drive API when folderId is provided
  let sheetId: string;
  let sheetUrl: string | undefined;

  if (options.folderId) {
    // Ensure folder is accessible before attempting create
    try {
      await drive.files.get({
        fileId: options.folderId,
        fields: "id, name, mimeType",
        supportsAllDrives: true,
      });
    } catch (err: any) {
      console.error(
        "❌ [SheetsAPI] Provided folderId is not accessible to the service account."
      );
      throw err;
    }

    const driveCreate = await drive.files.create({
      requestBody: {
        name: title,
        mimeType: "application/vnd.google-apps.spreadsheet",
        parents: [options.folderId],
      },
      fields: "id, webViewLink, parents",
      supportsAllDrives: true,
    });
    sheetId = driveCreate.data.id as string;
    sheetUrl = driveCreate.data.webViewLink as string | undefined;
    console.log(
      `📄 [SheetsAPI] Spreadsheet created via Drive API in folder ${options.folderId}`
    );
  } else {
    // Create in service account root via Sheets API
    const createRes = await sheets.spreadsheets.create({
      requestBody: {
        properties: { title },
        sheets: [
          {
            properties: { title: "Sheet1" },
          },
        ],
      },
      fields: "spreadsheetId,spreadsheetUrl",
    });
    sheetId = createRes.data.spreadsheetId as string;
    sheetUrl = createRes.data.spreadsheetUrl as string;
  }

  // Write header row
  await sheets.spreadsheets.values.update({
    spreadsheetId: sheetId,
    range: "Sheet1!A1:" + String.fromCharCode(64 + headers.length) + "1",
    valueInputOption: "RAW",
    requestBody: { values: [headers] },
  });

  // If we created in root (no folderId), consider later move step (handled by caller)

  // Share with emails if provided
  if (options.shareWithEmails?.length) {
    for (const email of options.shareWithEmails) {
      try {
        await drive.permissions.create({
          fileId: sheetId,
          requestBody: { type: "user", role: "writer", emailAddress: email },
          fields: "id",
          sendNotificationEmail: false,
          supportsAllDrives: true,
        });
        console.log(`🔗 Shared spreadsheet with ${email}`);
      } catch (err: any) {
        console.warn(`⚠️ Failed to share with ${email}:`, err?.message || err);
      }
    }
  }

  return { sheetId, sheetUrl };
}

async function appendRows(
  sheets: any,
  sheetId: string,
  values: (string | number | null)[][]
) {
  if (!values.length) return;
  await sheets.spreadsheets.values.append({
    spreadsheetId: sheetId,
    range: "Sheet1!A2",
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values },
  });
}

export const sheetSyncGoogleApiTool = createTool<SyncInput, SyncOutput>({
  id: "sheet-sync-google-api",
  description:
    "Synchronize test cases to Google Sheets using Google APIs (no MCP).",
  inputSchema: z.object({
    specId: z.string().describe("Stable identifier for the spec"),
    cases: z
      .array(
        z.object({
          req_id: z.string(),
          title: z.string(),
          type: z.string(),
          preconditions: z.array(z.string()),
          steps: z.array(z.string()),
          expected: z.string(),
        })
      )
      .describe("Test cases to sync"),
    folderId: z
      .string()
      .optional()
      .describe("Optional Drive folder ID for the sheet"),
    shareWithEmails: z
      .array(z.string())
      .optional()
      .describe("Optional list of emails to grant writer access"),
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
  execute: async ({ context }) => {
    const start = Date.now();
    console.log("🔄 [SheetsAPI] Starting sheet sync...");

    const { specId, cases, folderId, shareWithEmails } = context as SyncInput;
    const effectiveFolderId = folderId || process.env.FOLDER_ID;
    if (effectiveFolderId) {
      console.log(`📁 [SheetsAPI] Using folderId: ${effectiveFolderId}`);
    } else {
      console.log(
        "📁 [SheetsAPI] No folderId provided; spreadsheet will be created in service account Drive root"
      );
    }
    if (!specId) throw new Error("specId is required");
    if (!cases || !Array.isArray(cases) || cases.length === 0) {
      throw new Error("No test cases provided for sync");
    }

    try {
      console.log("🔑 Initializing Google clients (Sheets, Drive)...");
      const { sheets, drive } = await getGoogleClients();

      // Log authenticated identity
      try {
        const about = await drive.about.get({
          fields: "user(emailAddress, displayName), storageQuota",
          supportsAllDrives: true,
        });
        const userStr = `${
          about.data.user?.displayName || "service-account"
        } <${about.data.user?.emailAddress || "n/a"}>`;
        console.log(`👤 [SheetsAPI] Authenticated as: ${userStr}`);
        const quota = about.data.storageQuota as any;
        if (quota) {
          const limit = quota.limit ? Number(quota.limit) : undefined;
          const usage = quota.usage ? Number(quota.usage) : undefined;
          const inDrive = quota.usageInDrive
            ? Number(quota.usageInDrive)
            : undefined;
          const trash = quota.usageInDriveTrash
            ? Number(quota.usageInDriveTrash)
            : undefined;
          const fmt = (n?: number) =>
            typeof n === "number"
              ? `${(n / 1024 ** 3).toFixed(2)} GB`
              : "unknown";
          console.log(
            `💾 [SheetsAPI] Storage quota — limit: ${fmt(limit)}, used: ${fmt(
              usage
            )}, inDrive: ${fmt(inDrive)}, inTrash: ${fmt(trash)}`
          );
        }
      } catch (e: any) {
        console.warn(
          "⚠️ [SheetsAPI] Could not fetch authenticated user info:",
          e?.message || e
        );
      }

      // If folder specified, resolve info for better diagnostics
      if (effectiveFolderId) {
        const folder = await getFolderInfo(drive, effectiveFolderId);
        if (folder) {
          console.log(
            `📁 [SheetsAPI] Resolved folder: name="${folder.name}", id=${
              folder.id
            }, webViewLink=${folder.webViewLink || "n/a"}`
          );
          const isFolder =
            folder.mimeType === "application/vnd.google-apps.folder";
          if (!isFolder) {
            console.warn(
              `⚠️ [SheetsAPI] Provided ID is not a folder (mimeType=${folder.mimeType})`
            );
          }
        } else {
          console.warn(
            "⚠️ [SheetsAPI] Could not resolve folder name; service account may lack access"
          );
        }
      }

      const title = `${specId}-test-cases`;
      console.log(`🔍 Searching for existing spreadsheet: ${title}`);
      const existing = await findSpreadsheetByName(
        drive,
        title,
        effectiveFolderId
      );

      const headers = [
        "Test Case ID",
        "Title",
        "Type",
        "Preconditions",
        "Steps",
        "Expected Result",
      ];

      let sheetId: string;
      let sheetUrl: string;

      if (existing) {
        sheetId = existing.id;
        sheetUrl = existing.url;
        console.log(`✅ Found existing sheet: ${sheetUrl}`);
      } else {
        console.log("📄 Creating new spreadsheet and writing headers...");
        const created = await createSpreadsheet(sheets, drive, title, headers, {
          folderId: effectiveFolderId,
          shareWithEmails,
        });
        sheetId = created.sheetId;
        sheetUrl = created.sheetUrl;
        console.log(`✅ Created new sheet: ${sheetUrl}`);

        // Verify parents after move
        try {
          const metaAfter = await drive.files.get({
            fileId: sheetId,
            fields: "id, parents",
            supportsAllDrives: true,
          });
          const parents = metaAfter.data.parents || [];
          console.log(
            `📌 [SheetsAPI] Spreadsheet parents: ${
              parents.join(", ") || "none"
            }`
          );
          if (parents.length) {
            // Attempt to print parent names
            for (const pid of parents) {
              try {
                const p = await drive.files.get({
                  fileId: pid,
                  fields: "id, name, mimeType",
                  supportsAllDrives: true,
                });
                console.log(
                  `   ↳ parent: name="${p.data.name}", id=${p.data.id}, type=${p.data.mimeType}`
                );
              } catch (err: any) {
                console.warn(
                  `   ↳ parent ${pid} (name lookup failed):`,
                  err?.message || err
                );
              }
            }
          }
        } catch (err: any) {
          console.warn(
            "⚠️ [SheetsAPI] Could not verify parents after move:",
            err?.message || err
          );
        }
      }

      // Prepare rows
      const rows = cases.map((tc) => [
        tc.req_id || "",
        tc.title || "",
        tc.type || "",
        Array.isArray(tc.preconditions) ? tc.preconditions.join("; ") : "",
        Array.isArray(tc.steps) ? tc.steps.join("; ") : "",
        tc.expected || "",
      ]);

      console.log(`📝 Appending ${rows.length} rows to the sheet...`);
      await appendRows(sheets, sheetId, rows);
      console.log("✅ Rows appended successfully");

      const sync_result = {
        specId,
        sheetId,
        sheetUrl,
        added: cases.map((c) => c.req_id),
        changed: [],
        deprecated: [],
        summary: {
          added: cases.length,
          changed: 0,
          deprecated: 0,
          lastSync: new Date().toISOString(),
        },
      };

      const ms = Date.now() - start;
      console.log(`📊 [SheetsAPI] Sync completed in ${ms}ms`);
      console.log(`🔗 Sheet URL: ${sync_result.sheetUrl}`);

      return { sync_result };
    } catch (err: any) {
      console.error("❌ [SheetsAPI] Sync failed:", err?.message || err);
      if (err?.stack) console.error(err.stack);
      throw err;
    }
  },
});
