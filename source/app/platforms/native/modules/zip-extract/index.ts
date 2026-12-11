import { requireOptionalNativeModule } from 'expo'

/** One ZIP entry as the core central-directory reader describes it (`ZipEntryRecord`, the fields the extractor needs). */
export type NativeZipEntry = {
  localOffset: number
  method: number
  compressedSize: number
  size: number
  crc32: number
}

type ZipExtractNative = {
  /**
   * Spec 026 (research R4): inflate ONE entry of `archive` into `dest` (both relative to the app's files folder, inside
   * `zip-import/`, `books/` or `staging/`), checking the local header, the real size and the CRC-32, and hashing the output
   * (SHA-256, lowercase hex). With `limit` below the entry size only the first `limit` bytes are written (a probe prefix:
   * no CRC check). Runs off the main thread; `cancelId` lets `cancel` stop it between buffers. Rejects with a `code`:
   * `INTEGRITY`, `NO_SPACE`, `CANCELLED`, `PATH_DENIED`, `READ_FAILED`.
   */
  extractEntry(options: {
    archive: string
    dest: string
    entry: NativeZipEntry
    limit?: number
    cancelId: string
  }): Promise<{ size: number; sha256: string }>
  cancel(cancelId: string): Promise<boolean>
}

/** `null` in Expo Go or in a native build made before the module — `npm run android` / `npm run ios` rebuilds it. */
export default requireOptionalNativeModule<ZipExtractNative>('ReadmateZipExtract')
