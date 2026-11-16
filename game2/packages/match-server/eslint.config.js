import { createConfig } from "../../eslint.base.js";
export default createConfig({
  forbiddenImports: ["three", "three/*", "@dimforge/*", "@gltf-transform/*", "@game2/sim", "@game2/physics-rapier", "@game2/terrain-assets", "@game2/client-web", "@game2/net-client", "@syncengine/client"],
});