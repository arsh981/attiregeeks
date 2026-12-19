// Wrangler bundles .wasm imports as compiled WebAssembly modules (used by custom-worker.ts for resvg).
declare module "*.wasm" {
  const mod: WebAssembly.Module;
  export default mod;
}
