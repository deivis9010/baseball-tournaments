import { useState } from 'react';
import Container from 'react-bootstrap/Container';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import { useTranslation } from '../core/i18n/use-translation';
import { PublicLayout } from '../core/layout/PublicLayout';

function Home() {
  const { t } = useTranslation();

  return (
    <Container>
      <h1>{t('app.name')}</h1>
      <p className="lead">{t('app.tagline')}</p>
    </Container>
  );
}

/**
 * Temporary shell: one public route inside the layout, with no sections yet.
 * TODO(H3): Task 9 replaces it with the real router, pages and navigation items.
 */
export function App() {
  const [router] = useState(() =>
    createBrowserRouter([
      {
        element: <PublicLayout brandKey="app.name" items={[]} />,
        children: [{ index: true, element: <Home /> }],
      },
    ]),
  );

  return <RouterProvider router={router} />;
}
