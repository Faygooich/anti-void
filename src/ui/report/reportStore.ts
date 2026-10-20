import type { ReportRef } from '../../model/reports';
import { Store } from '../../utils/emitter';

/** What the report window is open for: a note to the support or a complaint, with a line on what it is about. */
export interface ReportAsk {
  ref: ReportRef;
  /** "@name" of whoever's content it is, for the line under the title. */
  name?: string;
}

export const reportAsk = new Store<ReportAsk | null>(null);

export const openReport = (ask: ReportAsk): void => reportAsk.set(ask);
