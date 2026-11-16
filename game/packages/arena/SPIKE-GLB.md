# Spike: byte-identical GLB export

Task 2.1. Requirements 17.2, 17.4, 17.6, 17.7, 17.8.

## Outcome

Chosen route: **`GLTFExporter` plus the `@gltf-transform/core` normaliser**. The documented fallback (building the glTF document directly) is not needed.

Fixture: a ground plane, two wall boxes in a `formation-0` group and one sphere, all sharing one material named `palette`, each mesh carrying `userData { placementId, kind }`. Texture is the Kenney `colormap.png`.

Results (`node scripts/spike-glb-determinism.ts`, Node 24, Windows):

| Check | Result |
| --- | --- |
| Raw `GLTFExporter` output, two runs in one process | identical |
| Normalised output, two runs in one process | identical |
| Normalised output, separate processes (two children compared with the in-process bytes) | identical |
| Texture embedded (image has a `bufferView`, no `uri`) | yes |
| No external reference (no buffer or image `uri`) | yes |
| Material textures limited to base colour (no emissive, occlusion, metallic-roughness) | yes |
| Placement `extras` kept on all four mesh nodes | yes |
| Embedded PNG bytes equal the original file (SHA-256) | yes |

Normalised fixture size is 18,764 bytes, SHA-256 `7f9fe132734fcb63c86337957d84d4ec85498c4cb745fa8bd41443aff82fec31`.

Not verified: a second operating system. The design asks for two operating systems, and only Windows was run. Repeat the script on Linux (CI) before the Exporter is declared final.

## Findings the Exporter task must carry over

1. **Node has no `FileReader`.** `GLTFExporter` reads its blobs through it. The spike installs a small adapter over `Blob.arrayBuffer()` (`ensureFileReader` in `scripts/glb-spike-lib.ts`). The Exporter must inject the same shim at its Node boundary, not at module level.
2. **Node has no canvas, so `GLTFExporter` cannot encode textures.** It throws on images that are not `HTMLImageElement`, canvas or `ImageBitmap`. The route therefore exports the scene with the material untextured (UVs are kept) and the normaliser attaches the original PNG bytes as the base colour texture. This also gives "no re-encode" for free, and a single merged texture. In the real Exporter the texture is chosen by material name from `textureFiles`.
3. The normaliser sets `asset.generator` to a fixed string. `@gltf-transform/core` keeps that value when writing.
4. Node and resource order come from the scene order, which is the ScenePlan order, so no extra sorting was needed for the fixture. The real normaliser should still sort materials, meshes and textures by name or asset id so that it does not depend on exporter traversal order.
5. A normal map is allowed by the design but is not exercised by the fixture. The check only rejects emissive, occlusion and metallic-roughness textures.

## Files

- `scripts/glb-spike-lib.ts`: fixture, export, normaliser and checks.
- `scripts/spike-glb-determinism.ts`: runs the comparison in-process and across processes, exit code 1 on any failure.
- `scripts/tsconfig.json`: type-checks the scripts and stops tooling from walking up to the repository root `tsconfig.json`, which references a missing project.
- `test/glb-determinism.test.ts`: fails if two exports of the fixture differ, and re-checks the embedding rules.
