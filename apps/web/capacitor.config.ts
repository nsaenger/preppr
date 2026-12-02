import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'de.ninesun.preppr',
  appName: 'Preppr',
  webDir: 'dist/web/browser',
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
};

export default config;
