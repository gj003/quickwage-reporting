
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { allEntities } from './entity-mapping';
import { DatabaseService } from './database.service';

@Module({
  imports: [TypeOrmModule.forFeature(allEntities)],
  providers: [
    DatabaseService,
  ],
  exports: [DatabaseService],
})
export class DatabaseModule {
}
