// hrms-nestjs/src/database/database.service.ts

import { getRepositoryToken } from '@nestjs/typeorm';
import {
  DataSource,
  DeleteResult,
  DeepPartial,
  EntitySchema,
  EntityManager,
  FindManyOptions,
  FindOneOptions,
  FindOptionsWhere,
  Repository,
  SelectQueryBuilder,
  UpdateResult,
} from 'typeorm';
import { allEntities, EntityCollection } from './entity-mapping';
import { OnModuleInit, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';

@Injectable()
export class DatabaseService implements OnModuleInit {
  // Stores repository instances for different entities.
  private models: Record<string, Repository<any>> = {};

  // Maps entity names to their respective entity classes.
  private entityMap: Record<string, any> = {};

  /**
   * Constructor to initialize repositories and entity mappings.
   * @param _job Repository for JobEntity.
   * @param _user Repository for UserEntity.
   */
  constructor(
    private readonly moduleRef: ModuleRef,
    private readonly dataSource: DataSource,
  ) {}

  onModuleInit() {
    for (const entity of allEntities) {
      const token = getRepositoryToken(entity);

      const repo = this.moduleRef.get<Repository<any>>(token, {
        strict: false,
      });

      // handle class or schema
      const entityName =
        entity instanceof EntitySchema ? entity.options.name : entity.name;

      this.models[entityName] = repo;
      this.entityMap[entityName] = entity;
    }
  }

  /**
   * Checks if the repository for the specified collection exists.
   * @param collection The name of the collection.
   * @returns The repository for the collection.
   * @throws Error if the repository is not found.
   */
  public getRepository(collection: EntityCollection): Repository<any> {
    const repo = this.models[collection];
    if (!repo) {
      throw new Error(`Entity for collection "${collection}" not found.`);
    }
    return repo;
  }

  async createOrUpdate<T>(
    collection: EntityCollection,
    whereClause: FindOneOptions<T> = {},
    params: DeepPartial<T>,
  ): Promise<T | null> {
    const firstEntity = await this.findOne(collection, whereClause);

    return firstEntity
      ? await this.updateOne(collection, whereClause, params)
      : await this.create(collection, params);
  }

  async findOne<T>(
    collection: EntityCollection,
    whereClause: FindOneOptions<T> = {},
  ): Promise<T> {
    return await this.getRepository(collection).findOne(whereClause);
  }

  async updateOne<T>(
    collection: EntityCollection,
    whereClause: FindOneOptions<T> = {},
    params: DeepPartial<T>,
  ): Promise<T | null> {
    const updated = await this.update(collection, whereClause, params);
    return updated ? (updated.pop() ?? null) : null;
  }

  async find<T>(
    collection: EntityCollection,
    whereClause: FindOneOptions<T> | FindManyOptions<T> = {},
  ): Promise<T[]> {
    const repo = this.getRepository(collection);

    return await repo.find(whereClause);
  }

  async update<T>(
    collection: EntityCollection,
    whereClause: FindOneOptions<T> | FindManyOptions<T> = {},
    params: DeepPartial<T>,
  ): Promise<T[] | null> {
    const entities = await this.find(collection, whereClause);
    return entities.length
      ? await this.getRepository(collection).save(
          entities.map((entity) => ({ ...entity, ...params })),
        )
      : null;
  }

  async create<T>(
    collection: EntityCollection,
    params: DeepPartial<T>,
  ): Promise<T> {
    const _repo = this.getRepository(collection);
    return _repo.save(_repo.create(params));
  }

  async createMany<T>(
    collection: EntityCollection,
    params: DeepPartial<T>[],
  ): Promise<T[]> {
    const repo = this.getRepository(collection);
    const entities = repo.create(params);
    return repo.save(entities);
  }

  async softDelete<T>(
    collection: EntityCollection,
    whereClause:
      | FindOneOptions<T>
      | FindManyOptions<T>
      | FindOptionsWhere<T>
      | FindOptionsWhere<T>[] = {},
  ): Promise<UpdateResult | DeleteResult> {
    const criteria =
      whereClause &&
      typeof whereClause === 'object' &&
      'where' in whereClause &&
      whereClause.where
        ? whereClause.where
        : whereClause;

    return this.getRepository(collection).softDelete(criteria as any);
  }

  /** Soft delete entities based on where conditions only. */
  async softDeleteWhereOnly<T>(
    collection: EntityCollection,
    where: FindOptionsWhere<T> | FindOptionsWhere<T>[],
  ): Promise<UpdateResult> {
    return this.getRepository(collection).softDelete(where);
  }

  async delete<T>(
    collection: EntityCollection,
    whereClause: FindOptionsWhere<T> = {},
  ) {
    return this.getRepository(collection).delete(whereClause);
  }

  async count<T>(
    collection: EntityCollection,
    whereClause: FindOneOptions<T> | FindManyOptions<T> = {},
  ): Promise<number> {
    return this.getRepository(collection).count(whereClause);
  }

  createQueryBuilder(
    collection: EntityCollection,
    alias: string,
  ): SelectQueryBuilder<any> {
    const repo = this.getRepository(collection);
    return repo.createQueryBuilder(alias);
  }

  async exists<T>(
    collection: EntityCollection,
    whereClause: FindOneOptions<T> = {},
  ): Promise<boolean> {
    return this.getRepository(collection).exists(whereClause);
  }

  /** Serialize a logical resource within a runInTransaction callback. */
  async acquireTransactionLock(key: string): Promise<void> {
    const repository = Object.values(this.models)[0];
    if (!repository?.manager.queryRunner?.isTransactionActive) {
      throw new Error(
        'Transaction locks require an active database transaction.',
      );
    }
    await repository.manager.query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [key],
    );
  }

  async transaction<T>(
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    const firstRepository = Object.values(this.models)[0];
    if (!firstRepository) {
      throw new Error('Database repositories are not initialized.');
    }
    return firstRepository.manager.transaction(work);
  }

  async transactionCreate<T>(
    manager: EntityManager,
    collection: EntityCollection,
    params: DeepPartial<T>,
  ): Promise<T> {
    const repository = manager.getRepository<any>(this.entityMap[collection]);
    return repository.save(repository.create(params)) as Promise<T>;
  }

  async transactionUpdateOne<T>(
    manager: EntityManager,
    collection: EntityCollection,
    whereClause: FindOneOptions<T>,
    params: DeepPartial<T>,
  ): Promise<T | null> {
    const repository = manager.getRepository<any>(this.entityMap[collection]);
    const entity = await repository.findOne(whereClause);
    if (!entity) return null;
    return repository.save({ ...entity, ...params }) as Promise<T>;
  }

  async transactionSoftDelete<T>(
    manager: EntityManager,
    collection: EntityCollection,
    where: FindOptionsWhere<T>,
  ): Promise<UpdateResult> {
    const repository = manager.getRepository<any>(this.entityMap[collection]);
    return repository.softDelete(where);
  }

  async transactionCreateOrUpdate<T>(
    manager: EntityManager,
    collection: EntityCollection,
    whereClause: FindOneOptions<T>,
    params: DeepPartial<T>,
  ): Promise<T> {
    const repository = manager.getRepository<any>(this.entityMap[collection]);
    const existing = await repository.findOne(whereClause);
    return repository.save(
      existing ? { ...existing, ...params } : repository.create(params),
    ) as Promise<T>;
  }
  /**
   * Runs `work` with a `DatabaseService`-shaped handle whose repositories are
   * all bound to a single DB transaction — every `find`/`create`/`updateOne`/
   * etc. call made through it (directly, or by any service `work` calls into
   * and hands the handle to) commits or rolls back together. Use this
   * whenever a multi-step write must not be left half-applied if a later
   * step throws.
   */
  async runInTransaction<T>(
    work: (trx: DatabaseService) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction((manager: EntityManager) =>
      work(this.withManager(manager)),
    );
  }

  /** Bind wrappers to an existing caller-owned transaction without starting another. */
  withManager(manager: EntityManager): DatabaseService {
    const trx = Object.create(DatabaseService.prototype) as DatabaseService;
    (trx as any).moduleRef = this.moduleRef;
    (trx as any).dataSource = this.dataSource;
    (trx as any).entityMap = this.entityMap;
    (trx as any).models = Object.fromEntries(
      Object.entries(this.entityMap).map(([name, entity]) => [
        name,
        manager.getRepository(entity),
      ]),
    );
    return trx;
  }
}
