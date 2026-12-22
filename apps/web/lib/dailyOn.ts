/**
 * Whether the Daily is on the site. Off since Dec 21, 2026.
 *
 * Off, it is in no menu and not in the sitemap, /daily sends a visitor to the
 * trade board, no card is drawn for a day, and a refresh makes no new days.
 * The page, the stored days and everyone's saved results are kept. To bring
 * it back, set this to true and run the build in dailyPuzzleBuild.test.ts.
 *
 * In a file of its own because the header reads it, and the header should not
 * load the rules index.
 */
export const DAILY_ON: boolean = false;
