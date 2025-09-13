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

interface TestCase {
    test_case_id: string;
    module: string;
    priority: 'High' | 'Medium' | 'Low';
    test_case_description: string;
    preconditions: string[];
    test_steps: string[];
    expected_results: string;
    test_type: 'Functional' | 'Integration' | 'Edge Case' | 'Negative';
}

interface TestCasesOutput {
    cases: TestCase[];
}

export const testCaseGeneratorTool = createTool({
    id: 'generate-test-cases',
    description: 'Generate deterministic test cases from structured user flows',
    inputSchema: z.object({
        flows: z.array(z.object({
            title: z.string(),
            actor: z.string(),
            goal: z.string(),
            main_path: z.array(z.string()),
            alternatives: z.array(z.string()),
            expected_result: z.string(),
        })),
    }),
    outputSchema: z.object({
        cases: z.array(z.object({
            test_case_id: z.string(),
            module: z.string(),
            priority: z.enum(['High', 'Medium', 'Low']),
            test_case_description: z.string(),
            preconditions: z.array(z.string()),
            test_steps: z.array(z.string()),
            expected_results: z.string(),
            test_type: z.enum(['Functional', 'Integration', 'Edge Case', 'Negative']),
        })),
    }),
    execute: async ({ context }) => {
        return generateTestCases(context.flows);
    },
});

// Create a stable slug from flow title
function createSlug(title: string): string {
    return title
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '') // Remove special characters
        .replace(/\s+/g, '-') // Replace spaces with hyphens
        .replace(/-+/g, '-') // Replace multiple hyphens with single
        .replace(/^-+|-+$/g, ''); // Trim hyphens from start/end
}

// Generate deterministic test cases from user flows
function generateTestCases(flows: UserFlow[]): TestCasesOutput {
    const cases: TestCase[] = [];

    console.log(`🧪 Generating test cases for ${flows.length} flows`);
    for (const flow of flows) {
        const module = extractModuleName(flow.title);
        const baseId = createSlug(flow.title);
        if (!flow.main_path || flow.main_path.length === 0) {
            throw new Error(`Test case generation error: No main_path steps parsed for flow "${flow.title}". Check the markdown under Main Path/Main Flow/Steps.`);
        }

        // Generate main functional test case based on the main path
        const mainCase = generateMainTestCase(flow, module, baseId, 1);
        cases.push(mainCase);

        // Generate alternative path test cases
        const alternativeCases = generateAlternativeTestCases(flow, module, baseId);
        cases.push(...alternativeCases);

        // Generate boundary/edge test cases
        const edgeCases = generateBoundaryTestCases(flow, module, baseId);
        cases.push(...edgeCases);

        // Generate negative test cases
        const negativeCases = generateNegativeTestCases(flow, module, baseId);
        cases.push(...negativeCases);
    }

    return { cases };
}

// Extract module name from flow title
function extractModuleName(title: string): string {
    // Remove version numbers and clean up title
    const cleanTitle = title.replace(/^\d+\.?\d*\s*/, '').trim();

    // Extract first meaningful part as module
    const parts = cleanTitle.split(/[-&\/]/);
    return parts[0].trim() || 'General';
}

// Generate main functional test case
function generateMainTestCase(flow: UserFlow, module: string, baseId: string, index: number): TestCase {
    const preconditions = [];

    // Add specific preconditions based on flow context
    if (flow.actor) {
        preconditions.push(`${flow.actor} has access to the system`);
    }

    // Add system/environment preconditions
    preconditions.push('System is operational and accessible');

    // Add goal-specific preconditions
    if (flow.goal && !flow.goal.toLowerCase().includes('system')) {
        preconditions.push(`Precondition: ${flow.goal.replace(/complete|successfully/gi, '').trim()}`);
    }

    if (!flow.main_path || flow.main_path.length === 0) {
        throw new Error(`Test case generation error: Flow "${flow.title}" has no main_path steps to build a main test case.`);
    }
    const steps = flow.main_path.map((step, idx) => `${idx + 1}. ${step}`);

    const result: TestCase = {
        test_case_id: `TC_${baseId.toUpperCase()}_FUNC_${String(index).padStart(3, '0')}`,
        module: module,
        priority: 'High',
        test_case_description: `Verify that ${flow.actor || 'user'} can ${flow.goal?.toLowerCase() || 'complete the main flow'} through the standard workflow`,
        preconditions: preconditions,
        test_steps: steps,
        expected_results: flow.expected_result || 'User successfully completes the workflow as expected',
        test_type: 'Functional',
    };

    return result;
}

// Generate alternative path test cases
function generateAlternativeTestCases(flow: UserFlow, module: string, baseId: string): TestCase[] {
    const cases: TestCase[] = [];
    let caseIndex = 1;

    for (const alternative of flow.alternatives) {
        // Skip alternatives that seem like negative cases
        if (isNegativeAlternative(alternative)) {
            continue;
        }

        const altCase = generateAlternativeTestCase(flow, alternative, module, baseId, caseIndex);
        if (altCase) {
            cases.push(altCase);
            caseIndex++;
        }
    }

    return cases;
}

// Generate alternative test case from alternative path
function generateAlternativeTestCase(flow: UserFlow, alternative: string, module: string, baseId: string, index: number): TestCase | null {
    const preconditions = [];

    if (flow.actor) {
        preconditions.push(`${flow.actor} has access to the system`);
    }
    preconditions.push('System is operational and accessible');
    preconditions.push(`Alternative scenario: ${alternative}`);

    // Create modified steps for alternative path
    let testSteps = [...(flow.main_path || [])];
    let expectedResult = flow.expected_result || 'Process completes successfully';
    let description = `Verify ${alternative.toLowerCase()}`;

    // Modify steps and expectations based on alternative content
    if (alternative.toLowerCase().includes('skip')) {
        description = `Verify that user can skip optional steps during ${flow.title?.toLowerCase()}`;
        expectedResult = 'User successfully completes the workflow with optional steps skipped';
    } else if (alternative.toLowerCase().includes('additional') || alternative.toLowerCase().includes('extra')) {
        description = `Verify that additional features work during ${flow.title?.toLowerCase()}`;
        expectedResult = 'User successfully completes the workflow with additional features enabled';
    } else if (alternative.toLowerCase().includes('loading') || alternative.toLowerCase().includes('processing')) {
        description = `Verify system behavior during loading/processing in ${flow.title?.toLowerCase()}`;
        expectedResult = 'System displays appropriate loading indicators and completes successfully';
    }

    if (!testSteps || testSteps.length === 0) {
        throw new Error(`Test case generation error: No steps available for alternative "${alternative}" in flow "${flow.title}".`);
    }

    const result: TestCase = {
        test_case_id: `TC_${baseId.toUpperCase()}_ALT_${String(index).padStart(3, '0')}`,
        module: module,
        priority: 'Medium',
        test_case_description: description,
        preconditions: preconditions,
        test_steps: testSteps.map((step, idx) => `${idx + 1}. ${step}`),
        expected_results: expectedResult,
        test_type: 'Integration',
    };

    return result;
}

// Generate boundary/edge test cases
function generateBoundaryTestCases(flow: UserFlow, module: string, baseId: string): TestCase[] {
    const cases: TestCase[] = [];
    let caseIndex = 1;

    // Generate boundary test cases based on the flow content
    if (flow.main_path.some(step => step.toLowerCase().includes('form') || step.toLowerCase().includes('input'))) {
        cases.push(generateFormBoundaryCase(flow, module, baseId, caseIndex++));
    }

    if (flow.main_path.some(step => step.toLowerCase().includes('verification') || step.toLowerCase().includes('email'))) {
        cases.push(generateVerificationBoundaryCase(flow, module, baseId, caseIndex++));
    }

    return cases;
}

// Generate negative test cases
function generateNegativeTestCases(flow: UserFlow, module: string, baseId: string): TestCase[] {
    const cases: TestCase[] = [];
    let caseIndex = 1;

    // Look for negative alternatives first
    for (const alternative of flow.alternatives) {
        if (isNegativeAlternative(alternative)) {
            const negativeCase = generateNegativeTestCase(flow, alternative, module, baseId, caseIndex);
            if (negativeCase) {
                cases.push(negativeCase);
                caseIndex++;
            }
        }
    }

    // Generate common negative cases based on flow content
    if (flow.main_path.some(step => step.toLowerCase().includes('form') || step.toLowerCase().includes('input'))) {
        cases.push(generateInvalidInputTestCase(flow, module, baseId, caseIndex++));
    }

    if (flow.main_path.some(step => step.toLowerCase().includes('email') || step.toLowerCase().includes('verification'))) {
        cases.push(generateInvalidVerificationTestCase(flow, module, baseId, caseIndex++));
    }

    return cases;
}

// Helper function to determine if an alternative represents a negative case
function isNegativeAlternative(alternative: string): boolean {
    const negativeKeywords = [
        'fail', 'error', 'invalid', 'wrong', 'incorrect', 'timeout', 'expired',
        'lockout', 'block', 'deny', 'reject', 'cancel', 'abort', 'interrupt',
        'missing', 'empty', 'null', 'undefined', 'exception', 'crash'
    ];

    return negativeKeywords.some(keyword =>
        alternative.toLowerCase().includes(keyword)
    );
}

// Generate form boundary test case
function generateFormBoundaryCase(flow: UserFlow, module: string, baseId: string, index: number): TestCase {
    return {
        test_case_id: `TC_${baseId.toUpperCase()}_EDGE_${String(index).padStart(3, '0')}`,
        module: module,
        priority: 'Medium',
        test_case_description: `Verify form validation with boundary values during ${flow.title?.toLowerCase()}`,
        preconditions: [
            `${flow.actor || 'User'} has access to the system`,
            'System is operational and accessible',
            'Test data with boundary values is prepared'
        ],
        test_steps: [
            '1. Navigate to the registration form',
            '2. Enter boundary values for required fields (min/max length)',
            '3. Attempt to submit the form',
            '4. Verify validation behavior'
        ],
        expected_results: 'System properly validates boundary values and provides appropriate feedback',
        test_type: 'Edge Case',
    };
}

// Generate verification boundary test case  
function generateVerificationBoundaryCase(flow: UserFlow, module: string, baseId: string, index: number): TestCase {
    return {
        test_case_id: `TC_${baseId.toUpperCase()}_EDGE_${String(index).padStart(3, '0')}`,
        module: module,
        priority: 'Medium',
        test_case_description: `Verify verification process edge cases during ${flow.title?.toLowerCase()}`,
        preconditions: [
            `${flow.actor || 'User'} has access to the system`,
            'System is operational and accessible',
            'Email verification system is active'
        ],
        test_steps: [
            '1. Complete registration form',
            '2. Wait for verification email',
            '3. Test verification with expired link',
            '4. Request new verification email'
        ],
        expected_results: 'System handles verification edge cases appropriately and provides clear user guidance',
        test_type: 'Edge Case',
    };
}

// Generate negative test case from alternative
function generateNegativeTestCase(flow: UserFlow, alternative: string, module: string, baseId: string, index: number): TestCase | null {
    const altLower = alternative.toLowerCase();

    let description = `Verify error handling when ${alternative.toLowerCase()}`;
    let steps = [...flow.main_path];
    let expectedResult = 'System displays appropriate error message and handles failure gracefully';

    return {
        test_case_id: `TC_${baseId.toUpperCase()}_NEG_${String(index).padStart(3, '0')}`,
        module: module,
        priority: 'High',
        test_case_description: description,
        preconditions: [
            `${flow.actor || 'User'} has access to the system`,
            'System is operational and accessible',
            `Error condition: ${alternative}`
        ],
        test_steps: steps.map((step, idx) => `${idx + 1}. ${step}`),
        expected_results: expectedResult,
        test_type: 'Negative',
    };
}

// Generate invalid input test case
function generateInvalidInputTestCase(flow: UserFlow, module: string, baseId: string, index: number): TestCase {
    return {
        test_case_id: `TC_${baseId.toUpperCase()}_NEG_${String(index).padStart(3, '0')}`,
        module: module,
        priority: 'High',
        test_case_description: `Verify system behavior with invalid input during ${flow.title?.toLowerCase()}`,
        preconditions: [
            `${flow.actor || 'User'} has access to the system`,
            'System is operational and accessible',
            'Invalid test data is prepared'
        ],
        test_steps: [
            '1. Navigate to the form/input area',
            '2. Enter invalid data (special characters, SQL injection attempts, etc.)',
            '3. Attempt to submit/process the invalid data',
            '4. Verify system response'
        ],
        expected_results: 'System properly validates input, rejects invalid data, and displays clear error messages',
        test_type: 'Negative',
    };
}

// Generate invalid verification test case
function generateInvalidVerificationTestCase(flow: UserFlow, module: string, baseId: string, index: number): TestCase {
    return {
        test_case_id: `TC_${baseId.toUpperCase()}_NEG_${String(index).padStart(3, '0')}`,
        module: module,
        priority: 'High',
        test_case_description: `Verify system behavior with invalid verification attempts during ${flow.title?.toLowerCase()}`,
        preconditions: [
            `${flow.actor || 'User'} has access to the system`,
            'System is operational and accessible',
            'Invalid verification tokens are prepared'
        ],
        test_steps: [
            '1. Complete initial registration process',
            '2. Attempt verification with invalid/malformed token',
            '3. Attempt verification with expired token',
            '4. Attempt multiple invalid verification attempts'
        ],
        expected_results: 'System properly handles invalid verification attempts, provides security measures, and displays appropriate error messages',
        test_type: 'Negative',
    };
}
