export { Buffer } from "buffer";
export const process = { env: {} as Record<string, string | undefined>, getBuiltinModule: () => ({}), nextTick: (f: (...a: unknown[]) => void, ...a: unknown[]) => queueMicrotask(() => f(...a)), browser: true, version: "", versions: {} };
export const global = globalThis;
