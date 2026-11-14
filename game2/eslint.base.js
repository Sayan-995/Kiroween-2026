import tseslint from "typescript-eslint";

const MUTABLE_COLLECTIONS = "Map|Set|WeakMap|WeakSet|Array";

/** Module scope must stay immutable (project principle: no module-level mutable singletons). */
const MODULE_SCOPE_RULES = [
  { selector: "Program > VariableDeclaration[kind='let']", message: "Top-level 'let' is forbidden. Module scope must be immutable." },
  { selector: "Program > VariableDeclaration[kind='var']", message: "Top-level 'var' is forbidden." },
  {
    selector: `Program > VariableDeclaration > VariableDeclarator[init.type='NewExpression'][init.callee.name=/^(${MUTABLE_COLLECTIONS})$/]`,
    message: "Mutable module-scope collections are forbidden.",
  },
  {
    selector: "Program > VariableDeclaration > VariableDeclarator[init.type='ArrayExpression']:not([id.typeAnnotation])",
    message: "Mutable module-scope arrays are forbidden. Use a readonly type or freeze.",
  },
  { selector: "Program > ExportNamedDeclaration > VariableDeclaration[kind='let']", message: "Exported 'let' is forbidden." },
  {
    selector: `Program > ExportNamedDeclaration > VariableDeclaration > VariableDeclarator[init.type='NewExpression'][init.callee.name=/^(${MUTABLE_COLLECTIONS})$/]`,
    message: "Mutable module-scope collections are forbidden.",
  },
];

/**
 * @param {{ forbiddenImports?: string[]; deterministic?: boolean; workspaceOnlyContracts?: boolean }} options
 */
export function createConfig(options = {}) {
  const { forbiddenImports = [], deterministic = false, workspaceOnlyContracts = false } = options;
  const rules = {
    "no-restricted-syntax": ["error", ...MODULE_SCOPE_RULES],
  };
  if (forbiddenImports.length > 0 || workspaceOnlyContracts) {
    const patterns = [...forbiddenImports];
    if (workspaceOnlyContracts) {
      patterns.push("@game2/*", "!@game2/contracts");
    }
    rules["no-restricted-imports"] = [
      "error",
      { patterns: [{ group: patterns, message: "This package may not import this module (see design.md, package layout)." }] },
    ];
  }
  if (deterministic) {
    rules["no-restricted-globals"] = [
      "error",
      { name: "window", message: "No DOM in deterministic code." },
      { name: "document", message: "No DOM in deterministic code." },
      { name: "Date", message: "No wall-clock time in deterministic code. Use the injected Clock." },
      { name: "performance", message: "No wall-clock time in deterministic code. Use the injected Clock." },
    ];
    rules["no-restricted-properties"] = [
      "error",
      { object: "Math", property: "random", message: "No unseeded randomness in deterministic code." },
      { object: "Date", property: "now", message: "No wall-clock time in deterministic code. Use the injected Clock." },
    ];
  }
  return tseslint.config(
    { ignores: ["dist/**", "node_modules/**", "public/**"] },
    ...tseslint.configs.recommended,
    { files: ["src/**/*.ts", "scripts/**/*.ts"], rules },
  );
}
