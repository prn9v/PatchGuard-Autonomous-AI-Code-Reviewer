const { TestEnvironment } = require('jest-environment-node');

const MODULES = ['tree-sitter', 'tree-sitter-typescript', 'tree-sitter-javascript', 'tree-sitter-python', 'tree-sitter-java'];
/** Loaded once per process, outside of Jest's module registry. */
const loaded = Object.fromEntries(MODULES.map((name) => [name, require(name)]));

/**
 * Jest gives every test file its own copy of each module. The native
 * Tree-sitter binding patches shared prototypes when it loads, so a second
 * copy in the same process breaks. All test files therefore share one.
 */
module.exports = class TreeSitterEnvironment extends TestEnvironment {
  constructor(config, context) {
    super(config, context);
    this.global.__treeSitterModules = loaded;
  }
};
