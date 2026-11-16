// Public entry point of @showdown/arena. Exports are explicit.
// Data side: no Three.js and no DOM. Render side: Three.js allowed.
// Nothing from src/viewer, and no collision, damage, visibility or movement function.

// ---- Data side: ports and config ----
export { CONFIG_VERSION } from './ports/arena-config.js';
export type {
  ArenaConfig,
  ConfigDeps,
  ConfigError,
  ConfigResult,
  CountSpec,
  ThemeConfig,
} from './ports/arena-config.js';
export type { Hasher } from './ports/hasher.js';
export type { FileProbe } from './ports/file-probe.js';
export type { FileSink, FileSinkError } from './ports/file-sink.js';
export type { AssetError, AssetErrorCode } from './ports/asset-error.js';

export {
  createArenaConfigApi,
  createDefaultConfigDeps,
  createNobleHasher,
  parseConfig,
  validateConfig,
  arenaConfigStructure,
  deriveGeometry,
  printConfig,
  hashConfig,
  DEFAULT_PRESET,
  DEFAULT_THEME,
  DEFAULT_WALL_SHAPE_IDS,
  DEFAULT_ZONE_LAYOUT_ID,
  LARGE_100,
  PRESETS,
  SHOWDOWN_60,
  SMALL_40,
  COUNT_CATEGORIES,
  HARD_COUNT_BOUNDS,
  hardMaxFor,
} from './data/config/index.js';
export type {
  ArenaConfigApi,
  ResolvedArena,
  DerivedGeometry,
  CountBound,
  CountCategory,
} from './data/config/index.js';

// ---- Data side: layout ----
export {
  COORDINATE_CONVENTION,
  KINDS,
  LAYOUT_FORMAT_VERSION,
  SIDES,
  ZONE_NAMES,
  createLayoutParser,
  createLayoutPrinter,
  buildHeader,
  verifyHeader,
  layoutJsonSchema,
  footprintJsonSchema,
  metresToMm,
  mmToMetresString,
  plainNumberString,
} from './data/layout/index.js';
export type {
  HidingArea,
  Kind,
  Layout,
  LayoutHeader,
  PathDef,
  Placement,
  PointMm,
  Side,
  ZoneDef,
  ZoneName,
  Result,
  ValidationError,
  LayoutJson,
  LayoutParser,
  LayoutPrinter,
  HeaderBoundary,
  HeaderGround,
} from './data/layout/index.js';

// ---- Data side: schema and rules ----
export {
  createBuiltInRules,
  createLayoutSchema,
  CORE_RULE_IDS,
  CoreRuleModificationError,
  DuplicateRuleIdError,
  RuleRegistryError,
  createRuleRegistry,
  runRules,
} from './data/schema/index.js';
export type {
  LayoutSchemaApi,
  LayoutSchemaOptions,
  LayoutRule,
  RuleContext,
  RuleRegistryOptions,
} from './data/schema/index.js';

// ---- Data side: footprint query (geometry only) ----
export { createFootprintQuery } from './data/footprint/index.js';
export type {
  FootprintQuery,
  FootprintQueryOptions,
  FootprintRecord,
  QueryError,
  QueryPoint,
} from './data/footprint/index.js';

// ---- Data side: generator and extension strategies ----
export {
  MAX_SEED,
  MIN_SEED,
  validateSeed,
  createGenerator,
  createDefaultWallShapeRegistry,
  createDefaultZoneLayoutRegistry,
  createWallShapeRegistry,
  createZoneLayoutRegistry,
  DuplicateStrategyIdError,
  CENTER_ARMS_DIAMOND_ID,
  centerArmsDiamond,
  CROSS_ID,
  L_ID,
  RING_OPENING_ID,
  STRAIGHT_ID,
  U_ID,
  crossShape,
  lShape,
  ringOpeningShape,
  straightShape,
  uShape,
} from './data/generator/index.js';
export type {
  GenerationError,
  GenerationErrorCode,
  Generator,
  GeneratorOptions,
  LayoutValidator,
  Seed,
  WallShapeStrategy,
  WallShapeContext,
  WallShapeRegistry,
  WallSegmentPlan,
  ZoneLayoutStrategy,
  ZoneLayoutRegistry,
  ZoneLayoutResult,
} from './data/generator/index.js';

// ---- Data side: scene plan ----
export { SCENE_GROUP_NAMES, planScene, sceneGroupForKind } from './data/plan/index.js';
export type { SceneGroupName, ScenePlan, ScenePlanNode } from './data/plan/index.js';

// ---- Data side: asset registry ----
export { createAssetRegistry } from './data/registry/registry.js';
export { ASSET_ENTRIES, KENNEY_PACK, NATURE_PACK, COLORMAP_PATH } from './data/registry/entries.js';
export { validateRegistry } from './data/registry/validate.js';
export type {
  AssetEntry,
  AssetKind,
  AssetRegistry,
  FootprintHint,
  MaterialSettings,
} from './data/registry/types.js';
export type {
  RegistryError,
  RegistryErrorCode,
  RegistryValidation,
  ValidateRegistryOptions,
} from './data/registry/validate.js';

// ---- Data side: geometry ----
export {
  createCheckedArith,
  plainArith,
  isqrt,
  createShapeOps,
  shapeOps,
  COSINE_TABLE,
  SINE_TABLE,
  TRIG_SCALE,
  cosScaled,
  normalizeDeg,
  sinScaled,
} from './data/geometry/index.js';
export type {
  Arith,
  Mm,
  Bounds,
  CircleShape,
  CompoundShape,
  PrimitiveShape,
  RectShape,
  Shape,
  ShapeOps,
} from './data/geometry/index.js';

// ---- Render side (may use Three.js) ----
export { createSceneBuilder } from './render/scene-builder.js';
export type { SceneBuilderDeps } from './render/scene-builder.js';
export type {
  BuildError,
  BuildErrorCode,
  BuildResult,
  Diagnostic,
  DiagnosticCode,
  KindTriangles,
  SceneBuilder,
  SceneStats,
} from './render/scene-builder-types.js';
export { createExporter } from './render/exporter.js';
export type { ExporterDeps } from './render/exporter.js';
export type {
  ExportConfig,
  ExportError,
  ExportErrorCode,
  ExportReport,
  Exporter,
  SizeContributor,
} from './render/exporter-types.js';
export type { AssetLoader, LoadedAsset } from './render/asset-loader.js';
export { createBrowserAssetLoader } from './render/browser-asset-loader.js';
export type { BrowserAssetLoaderOptions, CreateTexture } from './render/browser-asset-loader.js';
