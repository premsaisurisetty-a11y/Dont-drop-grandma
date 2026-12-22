interface PokiSdk {
  init(): Promise<void>;
  gameLoadingFinished(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  commercialBreak(): Promise<void>;
  shareableURL(params: Record<string, string>): Promise<string>;
  getURLParam(name: string): string | null | undefined;
}

const SDK_URL = 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js';
const INIT_TIMEOUT_MS = 4000;

export async function initPoki(): Promise<PokiSdk | null> {
  if (import.meta.env.MODE !== 'poki') return null;

  const script = document.createElement('script');
  script.src = SDK_URL;
  script.async = true;

  return new Promise((resolve) => {
    const finish = (sdk: PokiSdk | null) => {
      clearTimeout(timeout);
      script.onload = script.onerror = null;
      if (!sdk) script.remove();
      resolve(sdk);
    };
    const timeout = window.setTimeout(() => finish(null), INIT_TIMEOUT_MS);

    script.onload = async () => {
      const sdk = (window as Window & { PokiSDK?: PokiSdk }).PokiSDK;
      try {
        await sdk?.init();
        finish(sdk ?? null);
      } catch {
        finish(null);
      }
    };
    script.onerror = () => finish(null);
    document.head.append(script);
  });
}
