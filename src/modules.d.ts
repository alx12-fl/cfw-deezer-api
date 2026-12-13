declare module "*.yaml" {
  const content: string;
  export default content;
}

declare module "*.wasm" {
  const mod: WebAssembly.Module;
  export default mod;
}
