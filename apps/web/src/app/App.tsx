import { RouterProvider } from 'react-router/dom';

import { router } from './router';

/** App shell: the router with every page. Providers that need no route (i18n) wrap it in `main.tsx`. */
export function App() {
  return <RouterProvider router={router} />;
}
