import { createConfig } from "../../eslint.base.js";
export default createConfig({ forbiddenImports: ["three", "three/*", "@gltf-transform/*", "@game2/sim", "@game2/terrain-assets", "@game2/client-web"] });
