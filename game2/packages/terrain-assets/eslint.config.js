import { createConfig } from "../../eslint.base.js";
export default createConfig({ forbiddenImports: ["three", "three/*", "@dimforge/*", "@game2/sim", "@game2/physics-rapier", "@game2/client-web"] });
