// Development only. Replaced by environment.prod.ts in production builds (angular.json fileReplacements),
// so the passphrase never ships.
export const environment = {
  production: false,
  devPassphrase: 'adminadmin' as string | null, // auto-unlocks the local account on startup
};
