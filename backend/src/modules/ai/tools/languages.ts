export const LANGUAGES = ['typescript', 'tsx', 'javascript', 'python', 'java'] as const;
export type Language = (typeof LANGUAGES)[number];

const BY_EXTENSION: Record<string, Language> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  java: 'java',
};

export const extensionOf = (path: string): string => /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';

/** The language Tree-sitter can parse this file as, or null. */
export const languageOf = (path: string): Language | null => BY_EXTENSION[extensionOf(path)] ?? null;

export const isJavaScriptFamily = (language: Language | null): boolean =>
  language === 'typescript' || language === 'tsx' || language === 'javascript';

const TEST_PATH =
  /(^|\/)(__tests__|tests?|spec|e2e)\/|\.(test|spec|int-spec|e2e-spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_test\.py$|(Test|Tests|IT)\.java$/;

export const isTestPath = (path: string): boolean => TEST_PATH.test(path);

const GENERATED_PATH =
  /(^|\/)(node_modules|vendor|dist|build|out|target|\.next|coverage|__pycache__|\.venv|generated|__snapshots__)\/|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|uv\.lock|Pipfile\.lock|composer\.lock|Cargo\.lock|go\.sum)$|\.min\.(js|css)$|\.(map|snap)$/;

/** Files that a person did not write, so reviewing them is noise. */
export const isGeneratedPath = (path: string): boolean => GENERATED_PATH.test(path);

const NON_CODE_EXTENSIONS = new Set([
  'md', 'mdx', 'txt', 'rst', 'adoc', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'pdf',
  'woff', 'woff2', 'ttf', 'eot', 'mp3', 'mp4', 'zip', 'gz', 'jar', 'css', 'scss', 'less', 'csv',
]);

export const isNonCodePath = (path: string): boolean => NON_CODE_EXTENSIONS.has(extensionOf(path));
