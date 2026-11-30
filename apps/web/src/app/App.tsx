import Container from 'react-bootstrap/Container';

// The app name is a brand, not translatable UI text, so it is not part of i18n.
const APP_NAME = 'Baseball Tournaments';

export function App() {
  return (
    <Container as="main" className="py-4">
      <h1>{APP_NAME}</h1>
    </Container>
  );
}
