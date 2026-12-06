// hrms-nestjs/src/database/entity-mapping.ts

import { EntitySchema } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { EntityClassOrSchema } from 'node_modules/@nestjs/typeorm/dist/interfaces/entity-class-or-schema.type.js';

const entitiesDir = path.join(__dirname, 'entities');

// helper: recursively collect all files inside a folder
function getEntityFiles(dir: string): string[] {
  return fs.readdirSync(dir).flatMap((file) => { 
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);

    if (stat.isDirectory()) {
      return getEntityFiles(fullPath); // recurse into subfolders
    }

    if (
      (file.endsWith('.entity.ts') || file.endsWith('.entity.js')) &&
      file !== 'index.ts'
    ) {
      return [fullPath];
    }

    return [];
  });
}

const entityFiles = getEntityFiles(entitiesDir);

// dynamically import all entities
export const allEntities: EntityClassOrSchema[] = entityFiles.flatMap(
  (file) => {
    const moduleExports = require(file);
    return Object.values(moduleExports);
  },
);

// build mapping with correct entity name
export const entityMapping: Record<string, any> = Object.fromEntries(
  allEntities.map((entity: any) => {
    const entityName =
      entity instanceof EntitySchema ? entity.options.name : entity.name;
    return [entityName, entity];
  }),
);

export type EntityCollection = keyof typeof entityMapping;
