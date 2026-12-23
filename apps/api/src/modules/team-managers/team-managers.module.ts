import { Module } from '@nestjs/common';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { TeamEntriesModule } from '../team-entries/team-entries.module';
import { TeamsModule } from '../teams/teams.module';
import { TournamentsModule } from '../tournaments/tournaments.module';
import { MyTeamsController } from './my-teams.controller';
import { MyTeamsService } from './my-teams.service';
import { TeamManagersController } from './team-managers.controller';
import { TeamManagersService } from './team-managers.service';

/**
 * The managers of the league's teams: the board assigns and removes them (`TeamManagersController`),
 * and a manager reads its own teams (`MyTeamsController`). It stores nothing of its own: a manager is a
 * core membership (`OrganizationsService`, global) of the delegable role `manager` scoped to a team.
 * Imports the teams, team entries and tournaments modules for their services; none imports this one.
 */
@Module({
  imports: [LeagueModule, TeamsModule, TeamEntriesModule, TournamentsModule],
  controllers: [TeamManagersController, MyTeamsController],
  providers: [TeamManagersService, MyTeamsService, TransactionRunner],
})
export class TeamManagersModule {}
