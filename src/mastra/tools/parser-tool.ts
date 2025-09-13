import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

interface UserFlow {
    title: string;
    actor: string;
    goal: string;
    main_path: string[];
    alternatives: string[];
    expected_result: string;
}

interface ParsedFlows {
    flows: UserFlow[];
}

export const parseMarkdownTool = createTool({
    id: 'parse-markdown-spec',
    description: 'Parse Markdown specification content into structured user flows. You can either provide markdownContent directly or use fileContent/fileName for uploaded files.',
    inputSchema: z.object({
        markdownContent: z.string().optional().describe('The raw Markdown content to parse (optional if using file upload)'),
        fileContent: z.string().optional().describe('Content from uploaded Markdown file'),
        fileName: z.string().optional().describe('Name of the uploaded file (for logging purposes)'),
    }),
    outputSchema: z.object({
        flows: z.array(z.object({
            title: z.string(),
            actor: z.string(),
            goal: z.string(),
            main_path: z.array(z.string()),
            alternatives: z.array(z.string()),
            expected_result: z.string(),
        })),
    }),
    execute: async ({ context }) => {
        // Use fileContent if provided, otherwise fall back to markdownContent
        const content = context.fileContent || context.markdownContent || '';

        if (!content) {
            throw new Error('No content provided. Please provide either markdownContent or upload a Markdown file.');
        }

        if (context.fileName) {
            console.log(`Processing uploaded file: ${context.fileName}`);
        }

        return parseMarkdownToFlows(content);
    },
});

function parseMarkdownToFlows(markdownContent: string): ParsedFlows {
    const flows: UserFlow[] = [];
    const lines = markdownContent.split('\n');

    let currentFlow: Partial<UserFlow> | null = null;
    let currentSection = '';
    let collectingSteps = false;
    let collectingAlternatives = false;
    let documentTitle: string | null = null;

    for (let i = 0; i < lines.length; i++) {
        const rawLine = lines[i];
        const line = rawLine.trim();

        // Detect document title (H1) and use it as the flow title
        if (/^#\s+/.test(line) && !/^##\s+/.test(line)) {
            // Finalize previous flow if exists
            if (currentFlow && currentFlow.title) {
                if (!currentFlow.expected_result && currentFlow.main_path && currentFlow.main_path.length > 0) {
                    currentFlow.expected_result = currentFlow.main_path[currentFlow.main_path.length - 1];
                }
                console.log(`🧾 Finalizing flow: "${currentFlow.title}" | steps=${currentFlow.main_path?.length || 0} | alts=${currentFlow.alternatives?.length || 0}`);
                flows.push(currentFlow as UserFlow);
            }

            documentTitle = line.replace(/^#\s+/, '').trim();
            currentFlow = {
                title: documentTitle,
                actor: '',
                goal: '',
                main_path: [],
                alternatives: [],
                expected_result: '',
            };
            currentSection = '';
            collectingSteps = false;
            collectingAlternatives = false;
            console.log(`🧭 Detected new flow (H1): "${currentFlow.title}"`);
            continue;
        }

        // Detect H2. Start a new flow ONLY if it's not a known section header
        if (/^##\s+/.test(line) && !/^###\s+/.test(line)) {
            const headerTextRaw = line.replace(/^##\s+/, '').trim();
            const headerKey = headerTextRaw.toLowerCase();
            const isSectionHeader = (
                headerKey === 'overview' || headerKey === 'description' ||
                headerKey === 'actor' || headerKey.includes('actor:') ||
                headerKey === 'goal' || headerKey.includes('goal:') ||
                headerKey === 'main path' || headerKey === 'main flow' || headerKey === 'steps' || headerKey === 'flow' ||
                headerKey === 'alternatives' || headerKey === 'alternative paths' || headerKey === 'variations' ||
                headerKey === 'expected result' || headerKey === 'expected outcome' || headerKey === 'outcome'
            );

            if (!isSectionHeader) {
                // Finalize previous flow
                if (currentFlow && currentFlow.title) {
                    if (!currentFlow.expected_result && currentFlow.main_path && currentFlow.main_path.length > 0) {
                        currentFlow.expected_result = currentFlow.main_path[currentFlow.main_path.length - 1];
                    }
                    console.log(`🧾 Finalizing flow: "${currentFlow.title}" | steps=${currentFlow.main_path?.length || 0} | alts=${currentFlow.alternatives?.length || 0}`);
                    flows.push(currentFlow as UserFlow);
                }

                // Start new flow from this H2
                currentFlow = {
                    title: headerTextRaw,
                    actor: '',
                    goal: '',
                    main_path: [],
                    alternatives: [],
                    expected_result: '',
                };
                currentSection = '';
                collectingSteps = false;
                collectingAlternatives = false;
                console.log(`🧭 Detected new flow (H2): "${currentFlow.title}"`);
                continue;
            } else {
                // Ensure we have a current flow when encountering section headers without an H1
                if (!currentFlow) {
                    currentFlow = {
                        title: documentTitle || 'Untitled Flow',
                        actor: '',
                        goal: '',
                        main_path: [],
                        alternatives: [],
                        expected_result: '',
                    };
                    console.log(`🧭 Initialized flow from section: "${currentFlow.title}"`);
                }
                // Fall through to generic section handling below
            }
        }

        // Handle ### headers that are subsections (but allow "Flow")
        if (line.startsWith('###')) {
            const headerText = line.toLowerCase();
            if (headerText.includes('flow')) {
                currentSection = 'main_path';
                collectingSteps = true;
                console.log('🔹 Entering main flow steps (### header)');
            }
            continue;
        }

        if (!currentFlow) {
            // Initialize a default flow if content comes before a title
            currentFlow = {
                title: documentTitle || 'Untitled Flow',
                actor: '',
                goal: '',
                main_path: [],
                alternatives: [],
                expected_result: '',
            };
            console.log(`🧭 Initialized flow (implicit): "${currentFlow.title}"`);
        }

        // Detect section headers (both ## and single word lines)
        const headerText = line.toLowerCase().replace(/^#+\s*/, '').trim();

        if (headerText === 'actor' || line.toLowerCase().includes('**actor:**') || line.toLowerCase().includes('actor:')) {
            currentSection = 'actor';
            collectingSteps = false;
            collectingAlternatives = false;
            if (line.includes(':')) {
                currentFlow.actor = extractAfterColon(line);
            }
            continue;
        }

        if (headerText === 'goal' || line.toLowerCase().includes('**goal:**') || line.toLowerCase().includes('goal:')) {
            currentSection = 'goal';
            collectingSteps = false;
            collectingAlternatives = false;
            if (line.includes(':')) {
                currentFlow.goal = extractAfterColon(line);
            }
            continue;
        }

        if (headerText === 'overview' || headerText === 'description') {
            currentSection = 'overview';
            collectingSteps = false;
            collectingAlternatives = false;
            continue;
        }

        if (headerText === 'main path' || headerText === 'main flow' || headerText === 'steps' || headerText === 'flow') {
            currentSection = 'main_path';
            collectingSteps = true;
            collectingAlternatives = false;
            console.log('🔹 Entering main flow steps');
            continue;
        }

        if (headerText === 'alternatives' || headerText === 'alternative paths' || headerText === 'variations' ||
            line.toLowerCase().includes('alternative') || line.toLowerCase().includes('variation') ||
            line.toLowerCase().includes('risk') || line.toLowerCase().includes('branch')) {
            currentSection = 'alternatives';
            collectingAlternatives = true;
            collectingSteps = false;
            console.log('🔸 Entering alternatives');
            continue;
        }

        if (headerText === 'expected result' || headerText === 'expected outcome' || headerText === 'outcome' ||
            line.toLowerCase().includes('**expected result:**') || line.toLowerCase().includes('expected result:') ||
            line.toLowerCase().includes('**expected outcome:**') || line.toLowerCase().includes('expected outcome:')) {
            currentSection = 'expected_result';
            collectingSteps = false;
            collectingAlternatives = false;
            if (line.includes(':')) {
                currentFlow.expected_result = extractAfterColon(line);
            }
            continue;
        }

        if (line.toLowerCase().includes('**trigger:**') || line.toLowerCase().includes('trigger:')) {
            currentFlow.goal = extractAfterColon(line);
            currentSection = 'trigger';
            continue;
        }

        // Collect numbered steps for main path
        if (collectingSteps && /^\d+\./.test(line)) {
            const stepText = line.replace(/^\d+\.\s*/, '').replace(/\*\*/g, '').trim();
            if (stepText) {
                currentFlow.main_path = currentFlow.main_path || [];
                currentFlow.main_path.push(stepText);
                console.log(`  ➕ Step: ${stepText}`);
            }
            continue;
        }

        // Also collect bullet steps for main path (not only numbered)
        if (collectingSteps && (line.startsWith('-') || line.startsWith('*'))) {
            const stepText = line.replace(/^[-*]\s*/, '').replace(/\*\*/g, '').trim();
            if (stepText) {
                currentFlow.main_path = currentFlow.main_path || [];
                currentFlow.main_path.push(stepText);
                console.log(`  ➕ Step (bullet): ${stepText}`);
            }
            continue;
        }

        // Also collect sub-bullets under numbered steps
        if (collectingSteps && (line.startsWith('   -') || line.startsWith('   *'))) {
            const subStepText = line.replace(/^\s*[-*]\s*/, '').trim();
            if (subStepText && currentFlow.main_path && currentFlow.main_path.length > 0) {
                // Append to the last step
                const lastStepIndex = currentFlow.main_path.length - 1;
                currentFlow.main_path[lastStepIndex] += ' - ' + subStepText;
                console.log(`    ↳ Sub-step: ${subStepText}`);
            }
            continue;
        }

        // Collect bullet points for alternatives
        if (collectingAlternatives && (line.startsWith('-') || line.startsWith('*'))) {
            const altText = line.replace(/^[-*]\s*/, '').trim();
            if (altText) {
                currentFlow.alternatives = currentFlow.alternatives || [];
                currentFlow.alternatives.push(altText);
                console.log(`  ➕ Alternative: ${altText}`);
            }
            continue;
        }

        // Handle horizontal rules that might indicate section breaks
        if (line.startsWith('---') || line.startsWith('***')) {
            collectingSteps = false;
            collectingAlternatives = false;
            currentSection = '';
            continue;
        }

        // Collect content based on current section
        if (currentFlow && line && !line.startsWith('#') && !line.startsWith('---') && !line.startsWith('***')) {
            if (currentSection === 'actor' && !currentFlow.actor) {
                currentFlow.actor = line.trim();
                continue;
            }

            if (currentSection === 'goal' && !currentFlow.goal) {
                currentFlow.goal = line.trim();
                continue;
            }

            if (currentSection === 'expected_result' && !currentFlow.expected_result) {
                currentFlow.expected_result = line.trim();
                continue;
            }
        }

        // Collect welcome page items as alternatives after horizontal rule
        if (currentFlow && line.startsWith('-') && !collectingSteps) {
            const altText = line.replace(/^[-*]\s*/, '').trim();
            if (altText && altText.length > 0) {
                currentFlow.alternatives = currentFlow.alternatives || [];
                currentFlow.alternatives.push(altText);
                console.log(`  ➕ Alternative (post-rule): ${altText}`);
            }
            continue;
        }
    }

    // Don't forget the last flow
    if (currentFlow && currentFlow.title) {
        // Set expected_result to the last step if not already set
        if (!currentFlow.expected_result && currentFlow.main_path && currentFlow.main_path.length > 0) {
            currentFlow.expected_result = currentFlow.main_path[currentFlow.main_path.length - 1];
        }
        console.log(`🧾 Finalizing flow: "${currentFlow.title}" | steps=${currentFlow.main_path?.length || 0} | alts=${currentFlow.alternatives?.length || 0}`);
        flows.push(currentFlow as UserFlow);
    }

    // Post-process flows to ensure they have all required fields with defaults
    const processedFlows = flows.map(flow => ({
        title: flow.title || '',
        actor: flow.actor || '',
        goal: flow.goal || '',
        main_path: flow.main_path || [],
        alternatives: flow.alternatives || [],
        expected_result: flow.expected_result || '',
    }));

    console.log(`✅ Parsed ${processedFlows.length} flows`);
    for (const f of processedFlows) {
        console.log(`   • ${f.title} | steps=${f.main_path.length} | alts=${f.alternatives.length}`);
        if (f.main_path.length === 0) {
            console.warn(`   ⚠️ No main steps detected for flow: ${f.title}`);
        }
    }

    return { flows: processedFlows };
}

function extractAfterColon(text: string): string {
    const colonIndex = text.indexOf(':');
    if (colonIndex !== -1) {
        return text.substring(colonIndex + 1).trim().replace(/\*\*/g, '');
    }
    return text.replace(/\*\*/g, '').trim();
}
