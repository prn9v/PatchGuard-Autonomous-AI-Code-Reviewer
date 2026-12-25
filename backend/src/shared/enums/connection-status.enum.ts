export enum ConnectionStatus {
  Connected = 'CONNECTED',
  /** Turned off in PatchGuard; the GitHub App can still read the repository. */
  Disconnected = 'DISCONNECTED',
  Suspended = 'SUSPENDED',
  /** The GitHub App no longer has access to the repository. */
  Uninstalled = 'UNINSTALLED',
}
