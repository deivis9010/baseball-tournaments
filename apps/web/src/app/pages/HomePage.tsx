import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';

import { useTranslation } from '../../core/i18n/use-translation';
import { useDocumentTitle } from '../../core/routing/use-document-title';
import './home.css';
import { ActionLink } from '../../core/ui/ActionButton';

/**
 * Provisional home page: a hero with the brand and the sign-in action, then the sections the
 * tournament will show. It is replaced by `features/tournament-home` when the baseball domain starts.
 */
export function HomePage() {
  const { t } = useTranslation();
  useDocumentTitle(t('home.title'), t('app.name'));

  const upcoming = [
    t('home.upcoming.schedule'),
    t('home.upcoming.results'),
    t('home.upcoming.standings'),
    t('home.upcoming.stats'),
  ];

  return (
    <>
      <section className="home-hero" aria-labelledby="home-hero-title">
        <Container>
          <h1 id="home-hero-title" className="home-hero-title display-4">
            {t('app.name')}
          </h1>
          <p className="home-hero-tagline h4 mb-2">{t('app.tagline')}</p>
          <p className="home-hero-description">{t('home.description')}</p>
          {/* A link that navigates is an anchor, not a button, so it keeps the link role. */}
          <ActionLink to="/admin" icon="login" className="home-hero-action">
            {t('home.enter')}
          </ActionLink>
        </Container>
      </section>

      <section className="home-upcoming" aria-labelledby="home-upcoming-title">
        <Container>
          <h2 id="home-upcoming-title" className="home-upcoming-title h4 mb-4">
            {t('home.upcomingTitle')}
          </h2>
          <Row xs={1} sm={2} lg={4} className="g-3">
            {upcoming.map((title) => (
              <Col key={title}>
                <Card className="home-upcoming-card">
                  <Card.Body>
                    <h3 className="home-upcoming-card-title">{title}</h3>
                    <span className="home-coming-soon">{t('home.comingSoon')}</span>
                  </Card.Body>
                </Card>
              </Col>
            ))}
          </Row>
        </Container>
      </section>
    </>
  );
}
