import type { LaunchdeckAPI } from '../shared/ipc';

declare global {
  interface Window {
    launchdeck: LaunchdeckAPI;
  }
}
