import { createConfig } from "../eslint.base.js";
export default createConfig({ forbiddenImports: ["@dimforge/*", "@syncengine/*", "@game2/match-server", "ws"] });
