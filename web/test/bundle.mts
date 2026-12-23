// load bundles one of the page's modules with esbuild, as the page is built, and imports it: a
// module with const enums (protocol.ts and what imports it) is more than Node's type stripping
// takes. The recordings are left out: a test plays none. A test helper, not a test.
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

export async function load<T>(src: string): Promise<T> {
  const out = await build({
    entryPoints: [fileURLToPath(new URL(`../src/${src}`, import.meta.url))],
    bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'silent',
    loader: { '.mp3': 'empty' },
  });
  return await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`) as T;
}
