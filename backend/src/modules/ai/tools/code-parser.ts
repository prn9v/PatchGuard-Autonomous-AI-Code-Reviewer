import Parser from 'tree-sitter';
import Java from 'tree-sitter-java';
import JavaScript from 'tree-sitter-javascript';
import Python from 'tree-sitter-python';
import TypeScript from 'tree-sitter-typescript';
import type { Language } from './languages';

type Node = Parser.SyntaxNode;

export type SymbolKind = 'function' | 'method' | 'class' | 'interface';

export interface CodeSymbol {
  name: string;
  /** `Class.method`, or just the name at the top level. */
  qualifiedName: string;
  kind: SymbolKind;
  /** The class a method belongs to. */
  parent?: string;
  /** First line, 1-based, including decorators and annotations. */
  startLine: number;
  endLine: number;
  /** Decorators or annotations as written, for example `@UseGuards(JwtAuthGuard)`. */
  decorators: string[];
}

export interface CodeImport {
  source: string;
  /** Local names. Empty for side-effect imports. */
  names: string[];
  line: number;
}

export interface CallSite {
  /** The called function or method without its receiver. */
  name: string;
  /** As written, for example `this.payments.charge`. */
  expression: string;
  line: number;
}

export interface CodeRoute {
  method: string;
  path: string;
  line: number;
  /** The handler, when it has a name. */
  handler?: string;
  /** Names used as guards or middleware for this route. */
  middleware: string[];
}

export interface LineRange {
  startLine: number;
  endLine: number;
}

export interface CodeOutline {
  language: Language;
  symbols: CodeSymbol[];
  imports: CodeImport[];
  calls: CallSite[];
  routes: CodeRoute[];
  /** SQL text that has values built into it instead of bound parameters. */
  sqlInterpolations: LineRange[];
  /** Error handlers that do nothing. */
  emptyHandlers: LineRange[];
  /** True when parts of the file could not be parsed. */
  hasErrors: boolean;
}

const GRAMMARS: Record<Language, unknown> = {
  typescript: TypeScript.typescript,
  tsx: TypeScript.tsx,
  javascript: JavaScript,
  python: Python,
  java: Java,
};

const parsers = new Map<Language, Parser>();

function parserFor(language: Language): Parser {
  let parser = parsers.get(language);
  if (!parser) {
    parser = new Parser();
    parser.setLanguage(GRAMMARS[language] as Parameters<Parser['setLanguage']>[0]);
    parsers.set(language, parser);
  }
  return parser;
}

/** Extracts the structure of one source file with Tree-sitter. Never throws for broken code. */
export function parseCode(text: string, language: Language): CodeOutline {
  // The default buffer rejects input above 32 KB.
  const bufferSize = Math.max(32 * 1024, Buffer.byteLength(text) * 2 + 1024);
  const tree = parserFor(language).parse(text, undefined, { bufferSize });
  const outline: CodeOutline = {
    language,
    symbols: [],
    imports: [],
    calls: [],
    routes: [],
    sqlInterpolations: [],
    emptyHandlers: [],
    hasErrors: tree.rootNode.hasError,
  };
  const visit = VISITORS[language];
  // An explicit stack: generated code can be nested deeper than the call stack allows.
  const stack: { node: Node; scope: Scope }[] = [{ node: tree.rootNode, scope: {} }];
  while (stack.length > 0) {
    const { node, scope } = stack.pop()!;
    const inner = visit(node, scope, outline) ?? scope;
    for (let index = node.namedChildCount - 1; index >= 0; index -= 1) {
      const child = node.namedChild(index);
      if (child) stack.push({ node: child, scope: inner });
    }
  }
  return outline;
}

/** The innermost function or method around a line, else the class. */
export function symbolAt(outline: CodeOutline, line: number): CodeSymbol | undefined {
  return outline.symbols
    .filter(({ startLine, endLine }) => startLine <= line && line <= endLine)
    .sort((a, b) => a.endLine - a.startLine - (b.endLine - b.startLine))[0];
}

/** Finds a symbol by plain or qualified name. */
export function findSymbol(outline: CodeOutline, name: string): CodeSymbol | undefined {
  return (
    outline.symbols.find(({ qualifiedName }) => qualifiedName === name) ??
    outline.symbols.find((symbol) => symbol.name === name)
  );
}

interface Scope {
  className?: string;
  /** The route prefix of a controller class. */
  routePrefix?: string;
  classDecorators?: string[];
}

type Visitor = (node: Node, scope: Scope, outline: CodeOutline) => Scope | undefined;

const lineOf = (node: Node): number => node.startPosition.row + 1;
const rangeOf = (node: Node): LineRange => ({
  startLine: lineOf(node),
  endLine: node.endPosition.row + 1,
});
const field = (node: Node, name: string): Node | null => node.childForFieldName(name);
const compact = (text: string, max = 160): string => text.replace(/\s+/g, ' ').slice(0, max);
const unquote = (text: string): string => text.replace(/^[a-zA-Z]*("""|'''|["'`])|("""|'''|["'`])$/g, '');
const lastName = (expression: string): string => /([\p{L}\p{N}_$]+)\s*$/u.exec(expression)?.[1] ?? expression;

function addSymbol(outline: CodeOutline, node: Node, name: string, kind: SymbolKind, scope: Scope, decorators: Node[]) {
  const first = decorators.reduce((line, decorator) => Math.min(line, lineOf(decorator)), lineOf(node));
  const parent = kind === 'method' ? scope.className : undefined;
  outline.symbols.push({
    name,
    qualifiedName: parent ? `${parent}.${name}` : name,
    kind,
    ...(parent ? { parent } : {}),
    startLine: first,
    endLine: rangeOf(node).endLine,
    decorators: decorators.map(({ text }) => compact(text)),
  });
}

const SQL = /\b(select\s[\s\S]*\bfrom|insert\s+into|update\s[\s\S]*\bset|delete\s+from)\b/i;
const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'all']);

/** Names inside `@UseGuards(A, B)` or similar, without the decorator itself. */
const decoratorArguments = (decorators: string[], pattern: RegExp): string[] =>
  decorators
    .filter((text) => pattern.test(text))
    .flatMap((text) => (text.slice(text.indexOf('(') + 1).match(/[A-Za-z_$][\w$]*/g) ?? []));

function joinPaths(...parts: (string | undefined)[]): string {
  const path = parts
    .flatMap((part) => (part ?? '').split('/'))
    .filter(Boolean)
    .join('/');
  return `/${path}`;
}

// --- TypeScript and JavaScript ---------------------------------------------

const JS_CALLABLE = new Set(['arrow_function', 'function_expression', 'generator_function', 'function']);

/** Decorators before a class member are its siblings; before a class they are its children or its export's. */
function jsDecorators(node: Node): Node[] {
  const own = node.namedChildren.filter(({ type }) => type === 'decorator');
  const exported = node.parent?.type === 'export_statement' ? node.parent : null;
  const onExport = exported ? exported.namedChildren.filter(({ type }) => type === 'decorator') : [];
  const before: Node[] = [];
  for (let sibling = node.previousNamedSibling; sibling?.type === 'decorator'; sibling = sibling.previousNamedSibling) {
    if (node.parent?.type === 'class_body') before.unshift(sibling);
  }
  return [...onExport, ...before, ...own];
}

function firstStringArgument(text: string): string | undefined {
  const match = /\(\s*(?:\{[^}]*?path\s*:\s*)?(["'`])([^"'`]*)\1/.exec(text);
  return match?.[2];
}

function jsImportNames(clause: Node): string[] {
  return clause
    .descendantsOfType(['identifier', 'import_specifier'])
    .filter((node) => node.type === 'import_specifier' || node.parent?.type !== 'import_specifier')
    .map((node) =>
      node.type === 'import_specifier' ? (field(node, 'alias') ?? field(node, 'name') ?? node).text : node.text,
    );
}

const visitJavaScript: Visitor = (node, scope, outline) => {
  switch (node.type) {
    case 'function_declaration':
    case 'generator_function_declaration': {
      const name = field(node, 'name')?.text;
      if (name) {
        addSymbol(outline, node, name, 'function', scope, []);
        // Next.js route handlers are exported functions named after the HTTP method.
        if (node.parent?.type === 'export_statement' && /^(GET|POST|PUT|PATCH|DELETE)$/.test(name)) {
          outline.routes.push({ method: name, path: '', line: lineOf(node), handler: name, middleware: [] });
        }
      }
      return { ...scope, className: undefined };
    }
    case 'class_declaration':
    case 'abstract_class_declaration':
    case 'class': {
      const name = field(node, 'name')?.text;
      if (!name) return undefined;
      const decorators = jsDecorators(node);
      addSymbol(outline, node, name, 'class', scope, decorators);
      const texts = decorators.map(({ text }) => compact(text));
      const controller = texts.find((text) => text.startsWith('@Controller'));
      return {
        className: name,
        classDecorators: texts,
        ...(controller ? { routePrefix: firstStringArgument(controller) ?? '' } : {}),
      };
    }
    case 'interface_declaration':
    case 'type_alias_declaration': {
      const name = field(node, 'name')?.text;
      if (name) addSymbol(outline, node, name, 'interface', scope, []);
      return undefined;
    }
    case 'method_definition': {
      const name = field(node, 'name')?.text;
      if (!name || node.parent?.type !== 'class_body') return undefined;
      const decorators = jsDecorators(node);
      addSymbol(outline, node, name, 'method', scope, decorators);
      addNestRoutes(outline, node, name, scope, decorators);
      return undefined;
    }
    case 'public_field_definition':
    case 'field_definition': {
      const name = (field(node, 'name') ?? field(node, 'property'))?.text;
      const value = field(node, 'value');
      if (name && value && JS_CALLABLE.has(value.type)) addSymbol(outline, node, name, 'method', scope, []);
      return undefined;
    }
    case 'variable_declarator': {
      const name = field(node, 'name');
      const value = field(node, 'value');
      if (name?.type === 'identifier' && value && isJsFunctionValue(value)) {
        addSymbol(outline, node.parent ?? node, name.text, 'function', scope, []);
      }
      if (value) addRequire(outline, name, value);
      return undefined;
    }
    case 'assignment_expression': {
      // CommonJS: exports.pay = (…) => {…}
      const left = field(node, 'left');
      const right = field(node, 'right');
      if (left?.type === 'member_expression' && right && JS_CALLABLE.has(right.type)) {
        addSymbol(outline, node, lastName(left.text), 'function', scope, []);
      }
      return undefined;
    }
    case 'import_statement': {
      const source = field(node, 'source');
      const clause = node.namedChildren.find(({ type }) => type === 'import_clause');
      if (source) {
        outline.imports.push({
          source: unquote(source.text),
          names: clause ? jsImportNames(clause) : [],
          line: lineOf(node),
        });
      }
      return undefined;
    }
    case 'export_statement': {
      const source = field(node, 'source');
      if (source) outline.imports.push({ source: unquote(source.text), names: [], line: lineOf(node) });
      return undefined;
    }
    case 'call_expression':
    case 'new_expression': {
      const target = field(node, 'function') ?? field(node, 'constructor');
      if (target && target.type !== 'import') {
        const expression = compact(target.text);
        outline.calls.push({ name: lastName(expression), expression, line: lineOf(node) });
        addExpressRoute(outline, node, target);
      }
      return undefined;
    }
    case 'template_string': {
      const interpolated = node.namedChildren.some(({ type }) => type === 'template_substitution');
      // sql`…${value}` and Prisma.sql`…` bind their values, so they are safe.
      const tagged = node.parent?.type === 'call_expression' && field(node.parent, 'arguments')?.id === node.id;
      if (interpolated && !tagged && SQL.test(node.text)) outline.sqlInterpolations.push(rangeOf(node));
      return undefined;
    }
    case 'binary_expression':
      addSqlConcatenation(outline, node, 'binary_expression');
      return undefined;
    case 'catch_clause': {
      const body = field(node, 'body');
      if (body && body.namedChildCount === 0) outline.emptyHandlers.push(rangeOf(node));
      return undefined;
    }
    default:
      return undefined;
  }
};

/** Direct functions, and functions wrapped in a call such as `React.memo(() => …)` or `asyncHandler(…)`. */
function isJsFunctionValue(value: Node): boolean {
  if (JS_CALLABLE.has(value.type)) return true;
  if (value.type !== 'call_expression') return false;
  return field(value, 'arguments')?.namedChildren.some(({ type }) => JS_CALLABLE.has(type)) ?? false;
}

function addRequire(outline: CodeOutline, name: Node | null, value: Node): void {
  const call = value.type === 'await_expression' ? value.namedChild(0) : value;
  if (call?.type !== 'call_expression') return;
  const target = field(call, 'function');
  if (target?.text !== 'require' && target?.type !== 'import') return;
  const source = field(call, 'arguments')?.namedChild(0);
  if (source?.type !== 'string') return;
  const names = name
    ? name.type === 'identifier'
      ? [name.text]
      : name.descendantsOfType(['shorthand_property_identifier_pattern', 'identifier']).map(({ text }) => text)
    : [];
  outline.imports.push({ source: unquote(source.text), names, line: lineOf(call) });
}

const NEST_ROUTE = /^@(Get|Post|Put|Patch|Delete|All|Options|Head|Sse)\b/;
const GUARD_DECORATOR = /^@(UseGuards|Roles|Auth|Permissions|RequirePermissions|UseInterceptors|UsePipes)\b/;

function addNestRoutes(outline: CodeOutline, node: Node, handler: string, scope: Scope, decorators: Node[]): void {
  if (scope.routePrefix === undefined) return;
  const texts = decorators.map(({ text }) => compact(text));
  for (const text of texts) {
    const method = NEST_ROUTE.exec(text)?.[1];
    if (!method) continue;
    outline.routes.push({
      method: method === 'Sse' ? 'GET' : method.toUpperCase(),
      path: joinPaths(scope.routePrefix, firstStringArgument(text)),
      line: lineOf(node),
      handler: scope.className ? `${scope.className}.${handler}` : handler,
      middleware: decoratorArguments([...(scope.classDecorators ?? []), ...texts], GUARD_DECORATOR),
    });
  }
}

/** `app.post('/pay', requireUser, pay)` in Express, Fastify, Hono and similar. */
function addExpressRoute(outline: CodeOutline, node: Node, target: Node): void {
  if (target.type !== 'member_expression') return;
  const method = field(target, 'property')?.text.toLowerCase();
  if (!method || !HTTP_METHODS.has(method)) return;
  const [path, ...rest] = field(node, 'arguments')?.namedChildren ?? [];
  if (!path || path.type !== 'string' || !unquote(path.text).startsWith('/') || rest.length === 0) return;
  const handler = rest.at(-1);
  outline.routes.push({
    method: method.toUpperCase(),
    path: unquote(path.text),
    line: lineOf(node),
    ...(handler && ['identifier', 'member_expression'].includes(handler.type) ? { handler: lastName(handler.text) } : {}),
    middleware: rest
      .slice(0, -1)
      .flatMap((argument) => (argument.type === 'array' ? argument.namedChildren : [argument]))
      .map((argument) => (argument.type === 'call_expression' ? (field(argument, 'function') ?? argument) : argument))
      .map(({ text }) => lastName(compact(text))),
  });
}

/** `"SELECT … WHERE id = " + id`. Only the outermost concatenation is reported. */
function addSqlConcatenation(outline: CodeOutline, node: Node, type: string): void {
  if (field(node, 'operator')?.text !== '+' || node.parent?.type === type) return;
  const parts: Node[] = [];
  const collect = (part: Node | null): void => {
    if (part?.type === type) {
      collect(field(part, 'left'));
      collect(field(part, 'right'));
    } else if (part) parts.push(part);
  };
  collect(node);
  const isText = ({ type: kind }: Node) => kind.includes('string');
  const text = parts.filter(isText).map((part) => unquote(part.text)).join(' ');
  if (parts.some((part) => !isText(part)) && SQL.test(text)) outline.sqlInterpolations.push(rangeOf(node));
}

// --- Python ------------------------------------------------------------------

function pythonDecorators(node: Node): Node[] {
  return node.parent?.type === 'decorated_definition'
    ? node.parent.namedChildren.filter(({ type }) => type === 'decorator')
    : [];
}

const visitPython: Visitor = (node, scope, outline) => {
  switch (node.type) {
    case 'class_definition': {
      const name = field(node, 'name')?.text;
      if (!name) return undefined;
      addSymbol(outline, node, name, 'class', scope, pythonDecorators(node));
      return { className: name };
    }
    case 'function_definition': {
      const name = field(node, 'name')?.text;
      if (!name) return undefined;
      const decorators = pythonDecorators(node);
      addSymbol(outline, node, name, scope.className ? 'method' : 'function', scope, decorators);
      addPythonRoutes(outline, node, name, decorators);
      return {};
    }
    case 'import_statement':
      for (const child of node.namedChildren) {
        const source = field(child, 'name')?.text ?? child.text;
        const alias = field(child, 'alias')?.text ?? source.split('.')[0]!;
        outline.imports.push({ source, names: [alias], line: lineOf(node) });
      }
      return undefined;
    case 'import_from_statement': {
      const module = field(node, 'module_name');
      if (!module) return undefined;
      const names = node.namedChildren
        .filter(({ id }) => id !== module.id)
        .map((child) => field(child, 'alias')?.text ?? child.text);
      outline.imports.push({ source: module.text, names, line: lineOf(node) });
      return undefined;
    }
    case 'call': {
      const target = field(node, 'function');
      if (!target) return undefined;
      const expression = compact(target.text);
      outline.calls.push({ name: lastName(expression), expression, line: lineOf(node) });
      if (/^(re_)?path$|^url$/.test(expression)) addDjangoRoute(outline, node);
      if (expression.endsWith('.format') && SQL.test(target.text)) outline.sqlInterpolations.push(rangeOf(node));
      return undefined;
    }
    case 'string':
      if (node.namedChildren.some(({ type }) => type === 'interpolation') && SQL.test(node.text)) {
        outline.sqlInterpolations.push(rangeOf(node));
      }
      return undefined;
    case 'binary_operator': {
      const left = field(node, 'left');
      if (field(node, 'operator')?.text === '%' && left?.type.includes('string') && SQL.test(left.text)) {
        outline.sqlInterpolations.push(rangeOf(node));
      } else addSqlConcatenation(outline, node, 'binary_operator');
      return undefined;
    }
    case 'except_clause': {
      const body = node.namedChildren.at(-1);
      const statements = body?.type === 'block' ? body.namedChildren.filter(({ type }) => type !== 'comment') : [];
      if (statements.length > 0 && statements.every(({ type, text }) => type === 'pass_statement' || text === '...')) {
        outline.emptyHandlers.push(rangeOf(node));
      }
      return undefined;
    }
    default:
      return undefined;
  }
};

function addPythonRoutes(outline: CodeOutline, node: Node, handler: string, decorators: Node[]): void {
  const texts = decorators.map(({ text }) => compact(text));
  for (const text of texts) {
    const match = /^@[\w.]+\.(route|get|post|put|patch|delete)\(/.exec(text);
    const path = match && firstStringArgument(text);
    if (!match || path === undefined || path === null) continue;
    const methods =
      match[1] === 'route'
        ? (/methods\s*=\s*[[(]([^\])]*)/.exec(text)?.[1]?.match(/[A-Za-z]+/g) ?? ['GET'])
        : [match[1]!];
    const others = texts.filter((other) => other !== text).map((other) => lastName(other.slice(1).split('(')[0]!));
    // FastAPI passes authentication as Depends(…) in the parameters.
    const depends = [...node.text.split(/\)\s*(?:->|:)/)[0]!.matchAll(/(?:Depends|Security)\(\s*([\w.]+)/g)].map(
      ([, name]) => lastName(name!),
    );
    for (const method of methods) {
      outline.routes.push({
        method: method.toUpperCase(),
        path: joinPaths(path),
        line: lineOf(node),
        handler,
        middleware: [...others, ...depends],
      });
    }
  }
}

function addDjangoRoute(outline: CodeOutline, node: Node): void {
  const [path, view] = field(node, 'arguments')?.namedChildren ?? [];
  if (path?.type !== 'string' || !view) return;
  const handler = lastName(view.text.replace(/\.as_view\(.*$/s, ''));
  outline.routes.push({ method: 'ALL', path: joinPaths(unquote(path.text)), line: lineOf(node), handler, middleware: [] });
}

// --- Java ----------------------------------------------------------------------

const JAVA_TYPES = new Set(['class_declaration', 'interface_declaration', 'enum_declaration', 'record_declaration']);

const javaAnnotations = (node: Node): Node[] =>
  node.namedChildren
    .filter(({ type }) => type === 'modifiers')
    .flatMap(({ namedChildren }) => namedChildren.filter(({ type }) => type.endsWith('annotation')));

const visitJava: Visitor = (node, scope, outline) => {
  if (JAVA_TYPES.has(node.type)) {
    const name = field(node, 'name')?.text;
    if (!name) return undefined;
    const annotations = javaAnnotations(node);
    addSymbol(outline, node, name, node.type === 'interface_declaration' ? 'interface' : 'class', scope, annotations);
    const texts = annotations.map(({ text }) => compact(text));
    const mapping = texts.find((text) => /^@(RequestMapping|Path)\b/.test(text));
    return { className: name, classDecorators: texts, routePrefix: mapping ? firstStringArgument(mapping) : undefined };
  }
  switch (node.type) {
    case 'method_declaration':
    case 'constructor_declaration': {
      const name = field(node, 'name')?.text;
      if (!name) return undefined;
      const annotations = javaAnnotations(node);
      addSymbol(outline, node, name, 'method', scope, annotations);
      addJavaRoutes(outline, node, name, scope, annotations);
      return undefined;
    }
    case 'import_declaration': {
      const source = node.namedChildren.find(({ type }) => type.endsWith('identifier'))?.text;
      if (source) outline.imports.push({ source, names: [lastName(source)], line: lineOf(node) });
      return undefined;
    }
    case 'method_invocation': {
      const name = field(node, 'name')?.text;
      const receiver = field(node, 'object')?.text;
      if (name) {
        outline.calls.push({ name, expression: compact(receiver ? `${receiver}.${name}` : name), line: lineOf(node) });
      }
      if (name === 'format' && SQL.test(field(node, 'arguments')?.namedChild(0)?.text ?? '')) {
        outline.sqlInterpolations.push(rangeOf(node));
      }
      return undefined;
    }
    case 'object_creation_expression': {
      const type = field(node, 'type')?.text.replace(/<.*$/s, '');
      if (type) outline.calls.push({ name: lastName(type), expression: `new ${type}`, line: lineOf(node) });
      return undefined;
    }
    case 'binary_expression':
      addSqlConcatenation(outline, node, 'binary_expression');
      return undefined;
    case 'catch_clause': {
      const body = field(node, 'body');
      if (body && body.namedChildCount === 0) outline.emptyHandlers.push(rangeOf(node));
      return undefined;
    }
    default:
      return undefined;
  }
};

const JAVA_AUTH_ANNOTATION = /^@(PreAuthorize|PostAuthorize|Secured|RolesAllowed|PermitAll|DenyAll)\b/;

function addJavaRoutes(outline: CodeOutline, node: Node, handler: string, scope: Scope, annotations: Node[]): void {
  const texts = annotations.map(({ text }) => compact(text));
  const middleware = [...(scope.classDecorators ?? []), ...texts]
    .filter((text) => JAVA_AUTH_ANNOTATION.test(text))
    .map((text) => text.slice(1).split('(')[0]!);
  const jaxPath = texts.find((text) => text.startsWith('@Path'));
  for (const text of texts) {
    const spring = /^@(Get|Post|Put|Patch|Delete|Request)Mapping\b/.exec(text)?.[1];
    const jax = /^@(GET|POST|PUT|PATCH|DELETE)$/.exec(text)?.[1];
    if (!spring && !jax) continue;
    const method = spring === 'Request' ? (/RequestMethod\.(\w+)/.exec(text)?.[1] ?? 'ALL') : (spring ?? jax)!;
    const own = spring ? (firstStringArgument(text) ?? /["']([^"']*)["']/.exec(text)?.[1]) : jaxPath && firstStringArgument(jaxPath);
    outline.routes.push({
      method: method.toUpperCase(),
      path: joinPaths(scope.routePrefix, own),
      line: lineOf(node),
      handler: scope.className ? `${scope.className}.${handler}` : handler,
      middleware,
    });
  }
}

const VISITORS: Record<Language, Visitor> = {
  typescript: visitJavaScript,
  tsx: visitJavaScript,
  javascript: visitJavaScript,
  python: visitPython,
  java: visitJava,
};
