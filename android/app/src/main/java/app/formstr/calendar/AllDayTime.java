package app.formstr.calendar;

import java.util.Calendar;
import java.util.TimeZone;

/**
 * All-day time conversion for the Android calendar provider.
 *
 * CalendarContract stores all-day events at UTC midnight (with
 * EVENT_TIMEZONE "UTC"), while the JS layer — like iOS EventKit — works with
 * all-day events as local midnight. Converting at the native boundary keeps
 * one contract for both platforms: an all-day event's begin/end are local
 * midnights of its calendar dates. Without this, an all-day event read in a
 * non-UTC zone (05:30 in India) failed the editor's local-midnight check and
 * was saved back as a timed 24-hour event.
 */
final class AllDayTime {
    private static final TimeZone UTC = TimeZone.getTimeZone("UTC");

    private AllDayTime() {}

    /** UTC midnight of a calendar date → local midnight of the same date in {@code zone}. */
    static long utcMidnightToLocal(long utcMs, TimeZone zone) {
        return sameDateMidnight(utcMs, UTC, zone);
    }

    /** Local midnight (or any time) of a calendar date in {@code zone} → UTC midnight of that date. */
    static long localToUtcMidnight(long localMs, TimeZone zone) {
        return sameDateMidnight(localMs, zone, UTC);
    }

    private static long sameDateMidnight(long ms, TimeZone from, TimeZone to) {
        Calendar source = Calendar.getInstance(from);
        source.setTimeInMillis(ms);
        Calendar target = Calendar.getInstance(to);
        target.clear();
        target.set(
                source.get(Calendar.YEAR),
                source.get(Calendar.MONTH),
                source.get(Calendar.DAY_OF_MONTH),
                0, 0, 0);
        return target.getTimeInMillis();
    }
}
