"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
var vitest_1 = require("vitest");
var contracts_1 = require("@syncengine/contracts");
var index_js_1 = require("../src/index.js");
(0, vitest_1.describe)("whiteboard package scaffold", function () {
    (0, vitest_1.it)("resolves @syncengine/contracts correctly", function () {
        (0, vitest_1.expect)(contracts_1.PACKAGE_NAME).toBe("@syncengine/contracts");
        (0, vitest_1.expect)(index_js_1.CONTRACTS_PACKAGE).toBe("@syncengine/contracts");
    });
    (0, vitest_1.it)("exports package metadata", function () {
        (0, vitest_1.expect)(index_js_1.WHITEBOARD_PACKAGE).toBe("@syncengine/whiteboard");
    });
});
