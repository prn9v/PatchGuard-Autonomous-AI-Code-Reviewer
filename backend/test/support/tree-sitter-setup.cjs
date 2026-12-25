/* Hands the shared Tree-sitter modules to the test file. See tree-sitter-environment.cjs. */
for (const [name, module] of Object.entries(globalThis.__treeSitterModules)) {
  jest.mock(name, () => module);
}
