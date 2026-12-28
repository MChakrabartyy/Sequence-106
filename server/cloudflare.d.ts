declare module '*.wasm' {
  const module: WebAssembly.Module;
  export default module;
}
declare module 'cloudflare:workers' {
  type Value = string | number | null | Uint8Array;
  export abstract class DurableObject {
    protected env: unknown;
    fetch?(request: Request): Promise<Response>;
    protected ctx: { storage: { sql: { exec(sql: string, ...values: Value[]): { toArray(): Record<string, unknown>[] } } } };
  }
}
