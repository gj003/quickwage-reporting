import { GoalEntity } from './goal.entity';

describe('GoalEntity.assignCodes', () => {
  it('generates one code and uses it for both code and goal_code', () => {
    const goal = new GoalEntity();

    goal.assignCodes();

    expect(goal.goalCode).toMatch(/^GOAL_/);
    expect(goal.code).toBe(goal.goalCode);
  });

  it('keeps a goal_code that was set explicitly and mirrors it into code', () => {
    const goal = new GoalEntity();
    goal.goalCode = 'GOAL_0001';

    goal.assignCodes();

    expect(goal.goalCode).toBe('GOAL_0001');
    expect(goal.code).toBe('GOAL_0001');
  });

  it('keeps an explicit code and uses it as goal_code when that is missing', () => {
    const goal = new GoalEntity();
    goal.code = 'GOAL_0002';

    goal.assignCodes();

    expect(goal.code).toBe('GOAL_0002');
    expect(goal.goalCode).toBe('GOAL_0002');
  });

  it('does not overwrite two codes that are already set', () => {
    const goal = new GoalEntity();
    goal.code = 'GOAL_0003';
    goal.goalCode = 'GOAL_0004';

    goal.assignCodes();

    expect(goal.code).toBe('GOAL_0003');
    expect(goal.goalCode).toBe('GOAL_0004');
  });
});
