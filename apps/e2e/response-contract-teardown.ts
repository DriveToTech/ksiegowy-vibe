// Runs while the mock API is still up. A page can render an error state that a test accepts,
// so a mock response that broke its shared schema fails the whole run here.
export default async function failOnMockContractViolations(): Promise<void> {
  const response = await fetch('http://localhost:3199/contract-violations');
  const violations = (await response.json()) as string[];
  if (violations.length > 0) {
    throw new Error(`Mock API broke response contracts:\n${[...new Set(violations)].join('\n')}`);
  }
}
