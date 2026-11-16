import tseslint from "typescript-eslint";

const MUTABLE_COLLECTIONS = "Map|Set|WeakMap|WeakSet|Array";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**"] },
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.ts", "scripts/**/*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Program > VariableDeclaration[kind='let']",
          message: "Top-level 'let' is forbidden. Module scope must be immutable.",
        },
        {
          selector: "Program > VariableDeclaration[kind='var']",
          message: "Top-level 'var' is forbidden.",
        },
        {
          selector: `Program > VariableDeclaration > VariableDeclarator[init.type='NewExpression'][init.callee.name=/^(${MUTABLE_COLLECTIONS})$/]`,
          message: "Mutable module-scope collections are forbidden.",
        },
        {
          selector: "Program > VariableDeclaration > VariableDeclarator[init.type='ArrayExpression']:not([id.typeAnnotation])",
          message: "Mutable module-scope arrays are forbidden. Use a readonly type or freeze.",
        },
        {
          selector: "Program > ExportNamedDeclaration > VariableDeclaration[kind='let']",
          message: "Exported 'let' is forbidden.",
        },
        {
          selector: `Program > ExportNamedDeclaration > VariableDeclaration > VariableDeclarator[init.type='NewExpression'][init.callee.name=/^(${MUTABLE_COLLECTIONS})$/]`,
          message: "Mutable module-scope collections are forbidden.",
        },
      ],
    },
  },
);
