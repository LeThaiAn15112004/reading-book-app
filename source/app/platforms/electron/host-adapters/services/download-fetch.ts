/**
 * Spec 021 (research R3, R5): the fetch the cloud download services use for the file's bytes.
 *
 * Main (`ipc/cloud.ipc.ts`) always passes the guarded fetch (15 s without a response, 30 s without data, failures
 * thrown as core's `NetworkFailureError`, the reachability check started early). The default here is the plain global
 * `fetch` on purpose: this folder is also reached from the shared UI's source graph, which must not pull in Desktop
 * runtime code under `electron/network/` (dependency rule R8). A test can pass any fetch.
 */
export type CloudDownloadFetch = (input: string, init: RequestInit) => Promise<Response>;

export const defaultCloudDownloadFetch: CloudDownloadFetch = (input, init) => fetch(input, init);
