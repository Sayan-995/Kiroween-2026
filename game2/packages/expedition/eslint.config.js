import { createConfig } from "../../eslint.base.js";
export default createConfig({ deterministic: true, workspaceOnlyContracts: true, forbiddenImports: ["three", "three/*", "@dimforge/*", "@gltf-transform/*"] });
