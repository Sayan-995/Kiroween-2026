/**
 * Three.js GLTFExporter reads its blobs through FileReader, which Node lacks.
 * This installs a small adapter over Blob.arrayBuffer when the host has no FileReader.
 * It only adds a missing global and never replaces one, so calling it again is harmless.
 */
export function ensureFileReader(): void {
  const g = globalThis as Record<string, unknown>;
  if (typeof g['FileReader'] !== 'undefined') return;

  class NodeFileReader {
    result: ArrayBuffer | string | null = null;
    onloadend: (() => void) | null = null;
    onload: (() => void) | null = null;
    readAsArrayBuffer(blob: Blob): void {
      void blob.arrayBuffer().then((buffer) => {
        this.result = buffer;
        this.onload?.();
        this.onloadend?.();
      });
    }
    readAsDataURL(blob: Blob): void {
      void blob.arrayBuffer().then((buffer) => {
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`;
        this.onload?.();
        this.onloadend?.();
      });
    }
  }
  g['FileReader'] = NodeFileReader;
}
