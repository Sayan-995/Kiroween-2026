import { createConfig } from "../../eslint.base.js";
export default createConfig({ deterministic: true, forbiddenImports: ["three", "three/*", "@dimforge/*", "@gltf-transform/*", "@game2/*"] });
