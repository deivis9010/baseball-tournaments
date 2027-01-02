import { describe, expect, it } from '@jest/globals';
import { Controller, type DynamicModule, type ExecutionContext, Get, type Type } from '@nestjs/common';
import { MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { DiscoveryModule, DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { IS_PUBLIC_KEY, Public } from '../../src/common/decorators/public.decorator';
import {
  ACCESS_POLICY_KEY,
  Authenticated,
  PlatformRoles,
} from '../../src/core/auth/decorators/access-policy.decorators';
import { AuthController } from '../../src/core/auth/auth.controller';
import { MeController } from '../../src/core/auth/me.controller';
import { PasswordSetupController } from '../../src/core/auth/password-setup.controller';
import { ExampleController } from '../../src/core/example/example.controller';
import { HealthController } from '../../src/core/health/health.controller';
import { OrganizationsController } from '../../src/core/organizations/organizations.controller';
import { UsersController } from '../../src/core/users/users.controller';
import { GameParticipantsController } from '../../src/modules/game-reports/game-participants.controller';
import { GameReportsController } from '../../src/modules/game-reports/game-reports.controller';
import { GamesController } from '../../src/modules/games/games.controller';
import { MyGamesController } from '../../src/modules/games/my-games.controller';
import { PlayerCurpSearchController } from '../../src/modules/players/identity/player-curp-search.controller';
import { PlayerIdentityController } from '../../src/modules/players/identity/player-identity.controller';
import { TeamEntriesController } from '../../src/modules/team-entries/team-entries.controller';
import { MyTeamsController } from '../../src/modules/team-managers/my-teams.controller';
import { TeamManagersController } from '../../src/modules/team-managers/team-managers.controller';
import { UmpiresController } from '../../src/modules/umpires/umpires.controller';

type ModuleImport = Type<unknown> | DynamicModule | Promise<DynamicModule> | undefined;

function isDynamicModule(value: unknown): value is DynamicModule {
  return typeof value === 'object' && value !== null && 'module' in value;
}

/** The entries of a module metadata list (`imports`, `controllers`) as unknowns. */
function listOf(target: object, key: string): unknown[] {
  const value: unknown = Reflect.getMetadata(key, target);
  return Array.isArray(value) ? (value as unknown[]) : [];
}

/**
 * Every controller reachable from `root`, read from the module metadata without building the app
 * (no database). Dynamic modules contribute their own `imports` and `controllers` too; conditional
 * imports (promises) are awaited, so the example module of the test environment is included.
 */
async function controllersOf(root: Type<unknown>): Promise<Type<unknown>[]> {
  const seen = new Set<unknown>();
  const controllers = new Set<Type<unknown>>();

  async function visit(entry: ModuleImport): Promise<void> {
    const resolved: unknown = await entry;
    if (resolved === undefined || seen.has(resolved)) return;
    seen.add(resolved);
    const moduleClass: unknown = isDynamicModule(resolved) ? resolved.module : resolved;
    if (typeof moduleClass !== 'function') return;
    const dynamicImports = isDynamicModule(resolved) ? (resolved.imports ?? []) : [];
    const dynamicControllers = isDynamicModule(resolved) ? (resolved.controllers ?? []) : [];
    for (const controller of [...listOf(moduleClass, MODULE_METADATA.CONTROLLERS), ...dynamicControllers]) {
      if (typeof controller === 'function') controllers.add(controller as Type<unknown>);
    }
    for (const child of [...listOf(moduleClass, MODULE_METADATA.IMPORTS), ...dynamicImports]) {
      await visit(child as ModuleImport);
    }
  }

  await visit(root);
  return [...controllers];
}

interface RouteAccess {
  readonly route: string;
  readonly isPublic: boolean;
  readonly policyCount: number;
}

/**
 * The access declarations of every route handler of the app: the controllers are registered in a
 * testing module (their dependencies mocked) and walked with `DiscoveryService` and `MetadataScanner`,
 * reading the metadata exactly as the guards do (`getAllAndOverride`, handler before class).
 */
async function routeAccessOf(controllers: Type<unknown>[]): Promise<RouteAccess[]> {
  const moduleRef = await Test.createTestingModule({ imports: [DiscoveryModule], controllers })
    .useMocker(() => ({}))
    .compile();
  const discovery = moduleRef.get(DiscoveryService);
  const scanner = moduleRef.get(MetadataScanner);
  const reflector = new Reflector();

  const routes: RouteAccess[] = [];
  for (const wrapper of discovery.getControllers()) {
    const { metatype } = wrapper;
    if (typeof metatype !== 'function') continue;
    const prototype = metatype.prototype as object;
    for (const name of scanner.getAllMethodNames(prototype)) {
      const handler: unknown = Reflect.get(prototype, name);
      // Only route handlers carry a path (`@Get()`, `@Post()`...); other methods are helpers.
      if (typeof handler !== 'function' || Reflect.getMetadata(PATH_METADATA, handler) === undefined) continue;
      const targets: [ReturnType<ExecutionContext['getHandler']>, Type<unknown>] = [handler, metatype as Type<unknown>];
      const policies = reflector.getAllAndOverride<readonly unknown[] | undefined>(ACCESS_POLICY_KEY, targets);
      routes.push({
        route: `${metatype.name}.${name}`,
        isPublic: reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, targets) === true,
        policyCount: policies?.length ?? 0,
      });
    }
  }
  await moduleRef.close();
  return routes;
}

async function routeAccessOfApp(): Promise<RouteAccess[]> {
  return routeAccessOf(await controllersOf(AppModule));
}

/** The routes that break the rule: public with a policy, or protected without exactly one. */
function misdeclared(routes: readonly RouteAccess[]): string[] {
  return routes
    .filter(({ isPublic, policyCount }) => (isPublic ? policyCount !== 0 : policyCount !== 1))
    .map(({ route }) => route);
}

/** Test-only controller with one route of each kind, to prove the scan catches the wrong ones. */
@Controller('fake-coverage')
class FakeCoverageController {
  @Get('forgotten')
  forgotten(): void {
    return undefined;
  }

  @Get('two')
  @Authenticated()
  @PlatformRoles('superAdmin')
  two(): void {
    return undefined;
  }

  @Get('public-and-policy')
  @Public()
  @Authenticated()
  publicAndPolicy(): void {
    return undefined;
  }

  @Get('public')
  @Public()
  open(): void {
    return undefined;
  }

  @Get('one')
  @Authenticated()
  one(): void {
    return undefined;
  }

  helper(): void {
    return undefined;
  }
}

/** Test-only controller with a class policy: a @Public handler inside it is public with a policy. */
@Authenticated()
@Controller('fake-class-policy')
class FakeClassPolicyCoverageController {
  @Get('inherited')
  inherited(): void {
    return undefined;
  }

  @Get('public-inside')
  @Public()
  publicInside(): void {
    return undefined;
  }
}

describe('Route access coverage', () => {
  it('finds the routes of the app, including the auth, account, administration, health, example, player identity, CURP search, team entries, team managers, my teams, umpires, games, my games, game reports and game participants controllers', async () => {
    const routes = await routeAccessOfApp();

    const names = routes.map(({ route }) => route);
    expect(names).toEqual(
      expect.arrayContaining([
        `${AuthController.name}.login`,
        `${MeController.name}.getMe`,
        `${MeController.name}.changePassword`,
        `${PasswordSetupController.name}.resetPassword`,
        `${UsersController.name}.create`,
        `${UsersController.name}.setStatus`,
        `${UsersController.name}.createResetLink`,
        `${OrganizationsController.name}.create`,
        `${OrganizationsController.name}.findPage`,
        `${OrganizationsController.name}.update`,
        `${OrganizationsController.name}.addMembership`,
        `${OrganizationsController.name}.removeMembership`,
        `${OrganizationsController.name}.findMemberships`,
        `${OrganizationsController.name}.findMembers`,
        `${HealthController.name}.check`,
        `${ExampleController.name}.create`,
        `${PlayerIdentityController.name}.find`,
        `${PlayerIdentityController.name}.set`,
        `${PlayerIdentityController.name}.reveal`,
        `${PlayerCurpSearchController.name}.search`,
        `${TeamEntriesController.name}.create`,
        `${TeamEntriesController.name}.findPage`,
        `${TeamEntriesController.name}.findById`,
        `${TeamManagersController.name}.assign`,
        `${TeamManagersController.name}.findPage`,
        `${TeamManagersController.name}.remove`,
        `${MyTeamsController.name}.findPage`,
        `${UmpiresController.name}.create`,
        `${UmpiresController.name}.findPage`,
        `${UmpiresController.name}.findById`,
        `${UmpiresController.name}.update`,
        `${GamesController.name}.create`,
        `${GamesController.name}.findPage`,
        `${GamesController.name}.findById`,
        `${MyGamesController.name}.findPage`,
        `${GameReportsController.name}.saveDraft`,
        `${GameReportsController.name}.submit`,
        `${GameReportsController.name}.findReport`,
        `${GameReportsController.name}.findRoster`,
        `${GameReportsController.name}.returnReport`,
        `${GameReportsController.name}.approve`,
        `${GameParticipantsController.name}.findParticipants`,
      ]),
    );
  });

  it('declares on every route either @Public or exactly one access policy, never both', async () => {
    const routes = await routeAccessOfApp();

    expect(misdeclared(routes)).toEqual([]);
  });

  it('flags a route without a policy, with two, or public with a policy, and ignores helper methods', async () => {
    const routes = await routeAccessOf([FakeCoverageController]);

    expect(routes.map(({ route }) => route)).not.toContain(`${FakeCoverageController.name}.helper`);
    expect(misdeclared(routes).sort()).toEqual(
      ['forgotten', 'publicAndPolicy', 'two'].map((name) => `${FakeCoverageController.name}.${name}`),
    );
  });

  it('flags a @Public handler inside a controller with a class policy, and accepts the inherited one', async () => {
    const routes = await routeAccessOf([FakeClassPolicyCoverageController]);

    expect(misdeclared(routes)).toEqual([`${FakeClassPolicyCoverageController.name}.publicInside`]);
  });
});
