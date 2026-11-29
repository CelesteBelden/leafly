import { DpapiSecretStore } from "./dpapi";

/**
 * Where access tokens and API keys live. Locally they are encrypted with Windows DPAPI;
 * a cloud deployment would swap in encrypted environment variables (docs/plan.md).
 */
export interface SecretStore {
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}

let store: SecretStore | undefined;

export function getSecretStore(): SecretStore {
  store ??= new DpapiSecretStore();
  return store;
}
