import { NotFoundException } from '@nestjs/common';

/**
 * A saved report was deleted, or this person may no longer open it. Schedules pause on this one;
 * any other failure only fails that run.
 */
export class ReportGoneException extends NotFoundException {}
