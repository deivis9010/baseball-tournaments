import { NotFoundException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import type { AppConfigService } from '../config/app-config.service';

export const GLOBAL_PREFIX = 'api';
export const OPENAPI_PATH = `${GLOBAL_PREFIX}/docs`;
export const JSON_BODY_LIMIT = '100kb';

type BootstrapConfig = Pick<AppConfigService, 'corsOrigins' | 'nodeEnv' | 'trustProxy'>;

/**
 * HTTP setup shared by `main.ts` and the e2e tests (`test/helpers/create-test-app.ts`), so both run
 * the same app. Call it before `listen()`/`init()`, on an app created with `bodyParser: false`
 * (the JSON parser is registered here, with our limit, in the right place).
 *
 * Express middleware runs in registration order. The resulting order of a request is:
 *   1. helmet: security headers on every response, errors and preflights included.
 *   2. CORS: answers preflights and adds `access-control-allow-origin` only for allowed origins.
 *   3. `rejectOutsidePrefix`: any path outside `/api` → 404 ROUTE_NOT_FOUND (through the filter).
 *   4. JSON body parser (100kb): its errors (400 malformed, 413 too large) go straight to the
 *      global filter, which logs them itself because the request logger has not run yet.
 *   5. pino-http (module middleware, added by Nest on `init`): request id and request log.
 *   6. Routes under `/api`: ThrottlerGuard → SessionGuard → AccessPolicyGuard → ValidationPipe →
 *      handler; AllExceptionsFilter on errors.
 *
 * Only JSON bodies are parsed: the API takes no forms, so urlencoded/raw bodies are not read.
 *
 * The global filter, pipe and guard are not registered here: they are APP_FILTER / APP_PIPE /
 * APP_GUARD providers of AppModule, so any app built from AppModule gets them without duplicates.
 */
export function configureApp(app: NestExpressApplication, config: BootstrapConfig): void {
  // One hop: behind a single reverse proxy, `req.ip` is the address that proxy saw (the last entry
  // of X-Forwarded-For). `true` would trust the first entry, which the client can forge, letting it
  // dodge the rate limit (which tracks `req.ip`).
  app.set('trust proxy', config.trustProxy ? 1 : false);
  // helmet's default CSP fits a JSON API. Swagger UI (development only) loads its scripts from
  // 'self' and uses inline styles, which the default CSP allows, so it needs no relaxed policy.
  app.use(helmet());
  app.enableCors({ origin: config.corsOrigins, credentials: true });
  app.use(rejectOutsidePrefix);
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
  app.setGlobalPrefix(GLOBAL_PREFIX);
  app.enableShutdownHooks();

  if (config.nodeEnv === 'development') {
    setUpOpenApi(app);
  }
}

interface PathRequest {
  readonly path: string;
}

/**
 * Nest mounts its 404 handler only under the global prefix, so a path outside `/api` would get the
 * default HTML 404 of Express. This sends it to the global filter instead (404 ROUTE_NOT_FOUND),
 * before its body is parsed.
 */
export function rejectOutsidePrefix(req: PathRequest, _res: unknown, next: (error?: unknown) => void): void {
  const prefix = `/${GLOBAL_PREFIX}`;
  const insidePrefix = req.path === prefix || req.path.startsWith(`${prefix}/`);
  next(insidePrefix ? undefined : new NotFoundException());
}

/** OpenAPI document and Swagger UI at `/api/docs`. Development only: it maps the whole API surface. */
function setUpOpenApi(app: NestExpressApplication): void {
  const document = SwaggerModule.createDocument(
    app,
    // Protected routes take the access token as `Authorization: Bearer <token>` (`@ApiBearerAuth()`).
    new DocumentBuilder().setTitle('Baseball Tournaments API').setVersion('0.0.0').addBearerAuth().build(),
  );
  SwaggerModule.setup(OPENAPI_PATH, app, document);
}
