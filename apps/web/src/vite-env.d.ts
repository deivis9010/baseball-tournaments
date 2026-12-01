/// <reference types="vite/client" />

// Typed `VITE_*` variables. They are PUBLIC: Vite bundles them into the JavaScript sent to the browser.
interface ImportMetaEnv {
  /** Base URL of the API: a same-origin path (default `/api`) or an http(s) URL. */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
