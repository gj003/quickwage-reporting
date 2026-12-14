import type { SelectQueryBuilder } from 'typeorm';

export enum HierarchyFilter {
  DIRECT = 'DIRECT',
  INDIRECT = 'INDIRECT',
}

export interface ApplyHierarchyOptions {
  jobDetailAlias: string;
  hierarchy?: HierarchyFilter;
  loginUserId: string;
}

export function applyHierarchyFilter<Q extends SelectQueryBuilder<any>>(
  qb: Q,
  { jobDetailAlias, hierarchy, loginUserId }: ApplyHierarchyOptions,
): Q {
  if (!hierarchy) return qb;

  const paramKey = `${jobDetailAlias}_loginUserId`;

  if (hierarchy === HierarchyFilter.DIRECT) {
    qb.andWhere(`${jobDetailAlias}.reporting_manager_user_id = :${paramKey}`, {
      [paramKey]: loginUserId,
    });
    return qb;
  }

  const rmJdAlias = `${jobDetailAlias}_rm_jd`;
  qb.innerJoin(
    'job_details',
    rmJdAlias,
    `${rmJdAlias}.user_id = ${jobDetailAlias}.reporting_manager_user_id`,
  ).andWhere(`${rmJdAlias}.reporting_manager_user_id = :${paramKey}`, {
    [paramKey]: loginUserId,
  });
  return qb;
}
