import {
  getCareerApproachCategories,
  getCareerDrivingCategories,
  getCareerNettScoringCategories,
  getCareerPuttingCategories,
  getCareerScratchScoringCategories,
  getCareerStreakCategories,
} from "@/lib/data/career-statistics";
import { getCareerAverageCategories } from "@/lib/data/career-ranks";
import type { StatCategory } from "@/lib/statistics";

export interface AllTimeCategories {
  nett: StatCategory[];
  scratch: StatCategory[];
  streaks: StatCategory[];
  driving: StatCategory[];
  approach: StatCategory[];
  putting: StatCategory[];
}

/**
 * Every career table, for All-time Statistics: the profile's career tables pooled over every
 * championship, with the career scoring averages and rounds under par from the profile's career
 * cards added to Nett and Scratch.
 */
export async function getAllTimeCategories(): Promise<AllTimeCategories> {
  const [nett, scratch, streaks, driving, approach, putting, averages] = await Promise.all([
    getCareerNettScoringCategories(),
    getCareerScratchScoringCategories(),
    getCareerStreakCategories(),
    getCareerDrivingCategories(),
    getCareerApproachCategories(),
    getCareerPuttingCategories(),
    getCareerAverageCategories(),
  ]);
  return { nett: [...averages.nett, ...nett], scratch: [...averages.scratch, ...scratch], streaks, driving, approach, putting };
}
