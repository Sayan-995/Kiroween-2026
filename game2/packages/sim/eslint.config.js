import { createConfig } from "../../eslint.base.js";
export default createConfig({ deterministic: true, forbiddenImports: ["three", "three/*", "@dimforge/*", "@gltf-transform/*", "@game2/terrain-assets", "@game2/physics-rapier", "@game2/client-web"] });
