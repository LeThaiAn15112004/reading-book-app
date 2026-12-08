/**
 * Spec 021 (research R3, R5): the fetch the cloud download services use for the file's bytes. By default it is the
 * guarded fetch (15 s without a response, 30 s without data, failures thrown as core's `NetworkFailureError`); Main
 * passes one that also starts the reachability check early. A test can pass any fetch.
 */
import { guardedFetch } from '../../network/guarded-fetch.js';

export type CloudDownloadFetch = (input: string, init: RequestInit) => Promise<Response>;

export const defaultCloudDownloadFetch: CloudDownloadFetch = (input, init) => guardedFetch(input, init);
