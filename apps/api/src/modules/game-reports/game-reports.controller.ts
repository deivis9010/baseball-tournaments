import {
  type GameReportResponse,
  type GameReportReviewResponse,
  type GameReportRosterResponse,
  type SubmitGameReportResponse,
  LEAGUE_ROLES,
} from '@baseball-tournaments/contracts/baseball';
import { Body, Controller, Get, Header, HttpCode, HttpStatus, Param, Post, Put, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import {
  OrganizationAdmin,
  OrganizationMember,
  OrganizationRoles,
} from '../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { type AuthRequest, auditContextOf } from '../../core/auth/request-context';
import { isOrganizationAdmin } from '../../core/organizations/organization-access';
import { OrganizationRoles as OrganizationRoleRegistry } from '../../core/organizations/organization-roles';
import {
  GameReportResponseDto,
  GameReportReviewResponseDto,
  GameReportRosterResponseDto,
  SubmitGameReportResponseDto,
  toGameReportResponse,
  toGameReportReviewResponse,
  toSubmitGameReportResponse,
} from './dto/game-report-response.dto';
import {
  ApproveGameReportDto,
  ReturnGameReportDto,
  toApproveGameReportInput,
  toReturnGameReportInput,
} from './dto/review-game-report.dto';
import { CorrectGameReportDto, toCorrectGameReportInput } from './dto/correct-game-report.dto';
import { SaveGameReportDraftDto, toSaveGameReportDraftInput } from './dto/save-game-report-draft.dto';
import { SubmitGameReportDto, toSubmitGameReportInput } from './dto/submit-game-report.dto';
import type { GameReportCaller } from './game-reports.types';
import { GameReportsService } from './game-reports.service';

/** Route of the resource, under the global prefix. */
export const GAME_REPORT_ROUTE = 'organizations/:organizationId/tournaments/:tournamentId/games/:gameId/report';

const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid organization id, tournament id or game id (`details.fields`).';
const NOT_FOUND =
  'TOURNAMENT_NOT_FOUND: no tournament with this id in this league. GAME_NOT_FOUND: no game with this id in ' +
  'this tournament.';
const READ_FORBIDDEN =
  'FORBIDDEN: not a member of this organization, or neither the board nor the assigned scorer (with an ' +
  'active scorer role). PASSWORD_CHANGE_REQUIRED: change it first.';
const REVIEW_FORBIDDEN =
  'FORBIDDEN: not the board of this organization (nor a super admin). PASSWORD_CHANGE_REQUIRED: change it first.';
const REVIEW_CONFLICT =
  'TOURNAMENT_CLOSED: the tournament is finished or cancelled. GAME_REVISION_CONFLICT: the game changed after ' +
  '`gameRevision`. GAME_STATUS_TRANSITION_INVALID: the game is not `submitted`. GAME_REPORT_REVISION_CONFLICT: ' +
  'the version changed after `reportRevision`.';

/**
 * The result report of a game under
 * `/api/organizations/:organizationId/tournaments/:tournamentId/games/:gameId/report`. HTTP only: it
 * maps the DTO to the service input and tells the service who calls and whether it is the board (the
 * same test as `@OrganizationAdmin()`: an admin role here or a super admin), which decides who reads and
 * what is hidden. Every answer is personal (`Cache-Control: no-store`).
 *
 * The scorer saves the draft and submits it to review (`@OrganizationRoles(scorer)`; the service also
 * requires the game's assigned scorer). The board returns the submitted version or approves and publishes
 * it, and corrects a published result (`@OrganizationAdmin()`). The board and the assigned scorer read it and the roster to capture from
 * (`@OrganizationMember()`, narrowed by the service).
 */
@ApiTags('game-reports')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiParam({ name: 'tournamentId', description: 'ObjectId of the tournament.' })
@ApiParam({ name: 'gameId', description: 'ObjectId of the game.' })
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.' })
@Controller(GAME_REPORT_ROUTE)
export class GameReportsController {
  constructor(
    private readonly reports: GameReportsService,
    private readonly roles: OrganizationRoleRegistry,
  ) {}

  private callerOf(user: AuthenticatedUser, organizationId: string): GameReportCaller {
    return { userId: user.id, isBoard: isOrganizationAdmin(user, organizationId, this.roles) };
  }

  @Put()
  @OrganizationRoles(LEAGUE_ROLES.SCORER)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    type: GameReportResponseDto,
    description: 'The saved draft: created at revision 1, or replaced at the next revision.',
  })
  @ApiBadRequestResponse({
    description:
      `${VALIDATION_FAILED} Also an invalid body: runs outside 0–99, innings outside 1–20, a result type ` +
      'other than `regular`, a tiebreak when the runs differ (`result.tiebreak`). GAME_RESULT_TIED: equal ' +
      'runs without a coin toss won by one of the two teams. GAME_PARTICIPANTS_INVALID: a team without ' +
      'participants, a participant of neither team, or a roster entry twice.',
  })
  @ApiForbiddenResponse({
    description:
      'FORBIDDEN: no scorer role in this organization, or not the scorer assigned to this game (or the role ' +
      'was removed). PASSWORD_CHANGE_REQUIRED: change it first.',
  })
  @ApiNotFoundResponse({ description: `${NOT_FOUND} ORGANIZATION_NOT_FOUND.` })
  @ApiConflictResponse({
    description:
      'TOURNAMENT_CLOSED: the tournament is finished or cancelled. GAME_REPORT_REVISION_CONFLICT: the draft ' +
      'changed after the `revision` sent (or another first save won). GAME_NOT_CAPTURABLE: the game is not ' +
      'scheduled or returned. GAME_NOT_STARTED: the league date of the game has not arrived. ' +
      'GAME_TIEBREAK_NOT_ALLOWED: the tournament decides ties by extra innings only. ' +
      'GAME_PARTICIPANT_INVALID: a roster entry that may not play for that team on the game date ' +
      '(`details.rosterEntryId`).',
  })
  async saveDraft(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('gameId', ParseObjectIdPipe) gameId: string,
    @Body() dto: SaveGameReportDraftDto,
  ): Promise<GameReportResponse> {
    const saved = await this.reports.saveDraft(
      organizationId,
      tournamentId,
      gameId,
      toSaveGameReportDraftInput(dto),
      this.callerOf(user, organizationId),
    );
    return toGameReportResponse(saved);
  }

  @Post('submission')
  @OrganizationRoles(LEAGUE_ROLES.SCORER)
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    type: SubmitGameReportResponseDto,
    description: 'The submitted version (immutable) and the game, now `submitted` at its next revision.',
  })
  @ApiBadRequestResponse({
    description:
      `${VALIDATION_FAILED} Also an invalid body (both revisions are required integers). The draft breaks a ` +
      'rule again: GAME_RESULT_TIED, GAME_PARTICIPANTS_INVALID.',
  })
  @ApiForbiddenResponse({
    description:
      'FORBIDDEN: no scorer role in this organization, or not the scorer assigned to this game (or the role ' +
      'was removed). PASSWORD_CHANGE_REQUIRED: change it first.',
  })
  @ApiNotFoundResponse({
    description: `${NOT_FOUND} ORGANIZATION_NOT_FOUND. GAME_REPORT_NOT_FOUND: the game has no draft to submit.`,
  })
  @ApiConflictResponse({
    description:
      'TOURNAMENT_CLOSED: the tournament is finished or cancelled. GAME_REVISION_CONFLICT: the game changed ' +
      'after `gameRevision`. GAME_NOT_CAPTURABLE: the game is not scheduled or returned (for example, already ' +
      'submitted). GAME_NOT_STARTED: the league date of the game has not arrived. ' +
      'GAME_REPORT_REVISION_CONFLICT: the draft changed after `reportRevision`. GAME_TIEBREAK_NOT_ALLOWED, ' +
      'GAME_PARTICIPANT_INVALID (`details.rosterEntryId`): the tournament or the roster changed since the draft.',
  })
  async submit(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('gameId', ParseObjectIdPipe) gameId: string,
    @Body() dto: SubmitGameReportDto,
    @Req() req: AuthRequest,
  ): Promise<SubmitGameReportResponse> {
    const submitted = await this.reports.submit(
      organizationId,
      tournamentId,
      gameId,
      toSubmitGameReportInput(dto),
      this.callerOf(user, organizationId),
      auditContextOf(user, req),
    );
    return toSubmitGameReportResponse(submitted);
  }

  @Post('return')
  @OrganizationAdmin()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    type: GameReportReviewResponseDto,
    description: 'The version, now `returned` with the comment, and the game, `returned` at its next revision.',
  })
  @ApiBadRequestResponse({
    description:
      `${VALIDATION_FAILED} Also an invalid body (both revisions are required integers, the comment at most 500 ` +
      'characters). GAME_REASON_REQUIRED: no comment (or only spaces).',
  })
  @ApiForbiddenResponse({ description: REVIEW_FORBIDDEN })
  @ApiNotFoundResponse({ description: `${NOT_FOUND} ORGANIZATION_NOT_FOUND.` })
  @ApiConflictResponse({ description: REVIEW_CONFLICT })
  async returnReport(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('gameId', ParseObjectIdPipe) gameId: string,
    @Body() dto: ReturnGameReportDto,
    @Req() req: AuthRequest,
  ): Promise<GameReportReviewResponse> {
    const returned = await this.reports.returnReport(
      organizationId,
      tournamentId,
      gameId,
      toReturnGameReportInput(dto),
      this.callerOf(user, organizationId),
      auditContextOf(user, req),
    );
    return toGameReportReviewResponse(returned);
  }

  @Post('approval')
  @OrganizationAdmin()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    type: GameReportReviewResponseDto,
    description: 'The version, now `approved`, and the game, `published` with its result at its next revision.',
  })
  @ApiBadRequestResponse({
    description:
      `${VALIDATION_FAILED} Also an invalid body (both revisions are required integers). The version breaks a ` +
      'rule again: GAME_RESULT_TIED, GAME_PARTICIPANTS_INVALID.',
  })
  @ApiForbiddenResponse({ description: REVIEW_FORBIDDEN })
  @ApiNotFoundResponse({ description: `${NOT_FOUND} ORGANIZATION_NOT_FOUND.` })
  @ApiConflictResponse({
    description:
      `${REVIEW_CONFLICT} GAME_TIEBREAK_NOT_ALLOWED, GAME_PARTICIPANT_INVALID (\`details.rosterEntryId\`): the ` +
      'tournament or the roster changed since the submission.',
  })
  async approve(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('gameId', ParseObjectIdPipe) gameId: string,
    @Body() dto: ApproveGameReportDto,
    @Req() req: AuthRequest,
  ): Promise<GameReportReviewResponse> {
    const approved = await this.reports.approve(
      organizationId,
      tournamentId,
      gameId,
      toApproveGameReportInput(dto),
      this.callerOf(user, organizationId),
      auditContextOf(user, req),
    );
    return toGameReportReviewResponse(approved);
  }

  @Post('correction')
  @OrganizationAdmin()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    type: GameReportReviewResponseDto,
    description:
      'The correction, a new `approved` version (the previous one is now `superseded`), and the game, still ' +
      '`published` with the new result at its next revision.',
  })
  @ApiBadRequestResponse({
    description:
      `${VALIDATION_FAILED} Also an invalid body: the shapes of a draft, \`gameRevision\` a required integer, ` +
      'the reason at most 300 characters. GAME_REASON_REQUIRED: no reason (or only spaces). GAME_RESULT_TIED, ' +
      'GAME_PARTICIPANTS_INVALID (`details.rosterEntryIds` for one player marked twice): the rules of a draft. ' +
      'GAME_CORRECTION_UNCHANGED: the same score, innings, coin toss and participants as the published result.',
  })
  @ApiForbiddenResponse({ description: REVIEW_FORBIDDEN })
  @ApiNotFoundResponse({ description: `${NOT_FOUND} ORGANIZATION_NOT_FOUND.` })
  @ApiConflictResponse({
    description:
      'TOURNAMENT_CLOSED: the tournament is cancelled (a finished one is corrected). GAME_REVISION_CONFLICT: ' +
      'the game changed after `gameRevision`. GAME_STATUS_TRANSITION_INVALID: the game is not `published`. ' +
      'GAME_TIEBREAK_NOT_ALLOWED, GAME_PARTICIPANT_INVALID (`details.rosterEntryId`): the tournament or the ' +
      'roster as they are now. GAME_REPORT_REVISION_CONFLICT: another correction was written at the same time.',
  })
  async correct(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('gameId', ParseObjectIdPipe) gameId: string,
    @Body() dto: CorrectGameReportDto,
    @Req() req: AuthRequest,
  ): Promise<GameReportReviewResponse> {
    const corrected = await this.reports.correct(
      organizationId,
      tournamentId,
      gameId,
      toCorrectGameReportInput(dto),
      this.callerOf(user, organizationId),
      auditContextOf(user, req),
    );
    return toGameReportReviewResponse(corrected);
  }

  @Get()
  @OrganizationMember()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: GameReportResponseDto, description: 'The draft of the game, or else its latest version.' })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({ description: `${NOT_FOUND} GAME_REPORT_NOT_FOUND: the game has no report yet.` })
  async findReport(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('gameId', ParseObjectIdPipe) gameId: string,
  ): Promise<GameReportResponse> {
    return toGameReportResponse(
      await this.reports.findReport(organizationId, tournamentId, gameId, this.callerOf(user, organizationId)),
    );
  }

  @Get('roster')
  @OrganizationMember()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    type: GameReportRosterResponseDto,
    description: 'The roster entries of each team that may play on the game date, by number.',
  })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  findRoster(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('gameId', ParseObjectIdPipe) gameId: string,
  ): Promise<GameReportRosterResponse> {
    return this.reports.findRoster(organizationId, tournamentId, gameId, this.callerOf(user, organizationId));
  }
}
