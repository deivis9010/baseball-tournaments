import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { Venue, VenueSchema } from './schemas/venue.schema';
import { VenuesController } from './venues.controller';
import { VenuesRepository } from './venues.repository';
import { VenuesService } from './venues.service';

/**
 * The league's venues (fields where games are played). Exports `VenuesService` so the games can call
 * `lockActiveVenue` and show the venue's name.
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: Venue.name, schema: VenueSchema }]), AuditLogModule, LeagueModule],
  controllers: [VenuesController],
  providers: [VenuesRepository, VenuesService, TransactionRunner],
  exports: [VenuesService],
})
export class VenuesModule {}
