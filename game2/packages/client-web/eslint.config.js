import { createConfig } from "../../eslint.base.js";
export default createConfig({ forbiddenImports: ["@dimforge/*", "@gltf-transform/*", "@syncengine/*", "@game2/match-server", "ws"] });
