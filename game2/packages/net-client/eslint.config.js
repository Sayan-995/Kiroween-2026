import { createConfig } from "../../eslint.base.js";
export default createConfig({
  forbiddenImports: ["three", "three/*", "@dimforge/*", "@gltf-transform/*", "node:*", "ws", "@game2/sim", "@game2/physics-rapier", "@game2/terrain-assets", "@game2/client-web", "@game2/match-server", "@syncengine/rooms", "@syncengine/gateway", "@syncengine/engine", "@syncengine/store"],
});