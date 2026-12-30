import { Module } from '@nestjs/common';
import { LeagueModule } from '../league/league.module';
import { ScorersController } from './scorers.controller';
import { ScorersService } from './scorers.service';

/**
 * The scorers of a league, read by the board to assign one to a game. A scorer is a core membership
 * (`OrganizationsService`, global); this module stores nothing.
 */
@Module({
  imports: [LeagueModule],
  controllers: [ScorersController],
  providers: [ScorersService],
})
export class ScorersModule {}
