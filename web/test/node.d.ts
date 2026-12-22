// The few names of Node the tests use, as narrow as their uses, in place of @types/node: a test
// that needs another adds it here.
declare const process: {
  argv: string[];
  env: Record<string, string | undefined>;
  exit(code?: number): never;
  exitCode?: number;
};

interface Buffer extends Uint8Array<ArrayBuffer> {
  toString(encoding: 'base64'): string;
}
declare const Buffer: {
  from(text: string, encoding?: 'base64'): Buffer;
};

declare module 'node:fs' {
  export function readFileSync(path: URL, encoding: 'utf8'): string;
  export function writeFileSync(path: URL, text: string): void;
}

declare module 'node:url' {
  export function fileURLToPath(url: URL): string;
}
