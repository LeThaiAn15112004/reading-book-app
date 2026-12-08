/**
 * Node resolve hook for the PDF search checks (`node --experimental-strip-types`, no Vite):
 *   - `@core` → `sdk-stub.mjs` (real text-search + chunk-text sources);
 *   - extensionless relative imports → the `.ts` file next to the importer;
 *   - core's `./x.js` relative imports → `./x.ts` (core is written for NodeNext resolution).
 */
import { register } from 'node:module'

const sdkStub = new URL('./sdk-stub.mjs', import.meta.url).href

register(
  'data:text/javascript,' +
    encodeURIComponent(`
      import { existsSync } from 'node:fs'
      import { fileURLToPath } from 'node:url'
      export async function resolve(specifier, context, next) {
        if (specifier === '@core') {
          return { url: ${JSON.stringify(sdkStub)}, shortCircuit: true }
        }
        if (
          (specifier.startsWith('./') || specifier.startsWith('../')) &&
          !/\.[cm]?[jt]sx?$/.test(specifier) &&
          context.parentURL?.startsWith('file:')
        ) {
          // Platform adapters (spec 009): the spikes run the Desktop renderer, so the .electron.ts file of a concern wins.

          const adapter = new URL(specifier + '.electron.ts', context.parentURL)

          if (existsSync(fileURLToPath(adapter))) return { url: adapter.href, shortCircuit: true }

          const candidate = new URL(specifier + '.ts', context.parentURL)
          if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }
        }
        if ((specifier.startsWith('./') || specifier.startsWith('../')) && specifier.endsWith('.js') && context.parentURL?.startsWith('file:')) {
          const ts = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
          if (existsSync(fileURLToPath(ts))) return { url: ts.href, shortCircuit: true }
        }
        return next(specifier, context)
      }
    `),
)
