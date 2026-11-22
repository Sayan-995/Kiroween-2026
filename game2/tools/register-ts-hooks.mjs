// Lets Node run TypeScript sources whose relative imports are written as `./x.js` (the style used for tsc output).
// Usage: node --experimental-transform-types --import <this file> script.ts
import { register } from 'node:module';

register('./ts-resolver.mjs', import.meta.url);
