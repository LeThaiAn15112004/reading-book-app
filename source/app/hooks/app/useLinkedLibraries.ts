import { useCallback, useEffect, useState } from 'react';
import type {
  ConnectionTestResult,
  ExternalCatalogEntry,
  ExternalLibraryConnector,
  ExternalLibraryInfo,
  ExternalLibraryProvider,
  LinkLibraryOptions,
} from '@core';
import { CompositeExternalLibraryConnector } from '../../platforms/electron/host-adapters/external-libraries/composite-connector.js';
import { setConnectorLanguage } from '../../platforms/electron/host-adapters/external-libraries/connector-language.js';
import { getUiLanguage, useUiLanguage } from '../../i18n';
import { registerLinkedProviderCheck } from '../library/importQueueStore';
import {
  getAllExternalLibrariesStatus,
  linkExternalLibrary,
  pullExternalCatalog,
  testExternalLibraryConnection,
  unlinkExternalLibrary,
} from '../../platforms/electron/host-adapters/services/external-library.js';

let defaultConnectorInstance: ExternalLibraryConnector | null = null;

function getSharedConnector(): ExternalLibraryConnector {
  if (!defaultConnectorInstance) {
    setConnectorLanguage(getUiLanguage());
    defaultConnectorInstance = new CompositeExternalLibraryConnector();
  }
  return defaultConnectorInstance;
}

/**
 * Spec 021 (research R5): tells the import queue whether a provider is still linked, so a cloud job restored after a
 * relaunch can fail as "link your account again" instead of downloading. Registered once at app start (Desktop); the
 * queue store itself never imports the cloud connector (R11).
 */
export function registerCloudLinkCheck(): void {
  registerLinkedProviderCheck(async (provider) => (await getSharedConnector().getProviderInfo(provider)).status === 'linked');
}

export interface UseLinkedLibrariesOptions {
  connector?: ExternalLibraryConnector;
  autoLoad?: boolean;
}

export function useLinkedLibraries(options?: UseLinkedLibrariesOptions) {
  const connector = options?.connector ?? getSharedConnector();
  // Connection messages are built in the interface language (spec 012).
  const uiLanguage = useUiLanguage();
  useEffect(() => setConnectorLanguage(uiLanguage), [uiLanguage]);
  const [providers, setProviders] = useState<Record<ExternalLibraryProvider, ExternalLibraryInfo>>({
    google_drive: {
      provider: 'google_drive',
      name: 'Google Drive', // i18n-ignore: product name
      status: 'unlinked',
      config: { apiKey: 'xxx' },
    },
    dropbox: {
      provider: 'dropbox',
      name: 'Dropbox',
      status: 'unlinked',
      config: { apiKey: 'xxx' },
    },
    onedrive: {
      provider: 'onedrive',
      name: 'Microsoft OneDrive', // i18n-ignore: product name
      status: 'unlinked',
      config: { apiKey: 'xxx' },
    },
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const all = await getAllExternalLibrariesStatus(connector);
      setProviders(all);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [connector]);

  useEffect(() => {
    if (options?.autoLoad !== false) {
      void refresh();
    }
  }, [options?.autoLoad, refresh]);

  const link = useCallback(
    async (
      provider: ExternalLibraryProvider,
      linkOpts?: LinkLibraryOptions,
    ): Promise<ExternalLibraryInfo> => {
      setIsLoading(true);
      setError(null);
      try {
        const info = await linkExternalLibrary(connector, provider, linkOpts);
        setProviders((prev) => ({
          ...prev,
          [provider]: info,
        }));
        return info;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [connector],
  );

  const unlink = useCallback(
    async (provider: ExternalLibraryProvider): Promise<void> => {
      setIsLoading(true);
      setError(null);
      try {
        await unlinkExternalLibrary(connector, provider);
        await refresh();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [connector, refresh],
  );

  const pullCatalog = useCallback(
    async (
      provider: ExternalLibraryProvider,
      query?: string,
      overrides?: Pick<LinkLibraryOptions, 'apiKey' | 'folderPath'>,
    ): Promise<ExternalCatalogEntry[]> => {
      setIsLoading(true);
      setError(null);
      try {
        const catalog = await pullExternalCatalog(connector, provider, query, overrides);
        await refresh();
        return catalog;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [connector, refresh],
  );

  const testConnection = useCallback(
    async (
      provider: ExternalLibraryProvider,
      testOpts?: LinkLibraryOptions,
    ): Promise<ConnectionTestResult> => {
      return testExternalLibraryConnection(connector, provider, testOpts);
    },
    [connector],
  );

  return {
    providers,
    isLoading,
    error,
    refresh,
    link,
    unlink,
    pullCatalog,
    testConnection,
  };
}
