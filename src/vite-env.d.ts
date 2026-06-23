/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the VersionDocs auth/server process. */
  readonly VITE_AUTH_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
