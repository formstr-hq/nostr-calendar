package app.formstr.calendar;

import static org.junit.Assert.assertEquals;

import java.util.TimeZone;
import org.junit.Test;

public class AllDayTimeTest {
    // 2026-12-24T00:00:00Z, as the provider stores the all-day "Christmas Eve".
    private static final long DEC_24_UTC_MIDNIGHT = 1798070400000L;
    private static final long DEC_25_UTC_MIDNIGHT = 1798156800000L;

    private static final TimeZone INDIA = TimeZone.getTimeZone("Asia/Kolkata");
    private static final TimeZone NEW_YORK = TimeZone.getTimeZone("America/New_York");

    @Test
    public void utcMidnightBecomesLocalMidnightOfSameDateEastOfUtc() {
        // 2026-12-24T00:00+05:30 == 2026-12-23T18:30Z
        assertEquals(1798050600000L, AllDayTime.utcMidnightToLocal(DEC_24_UTC_MIDNIGHT, INDIA));
    }

    @Test
    public void utcMidnightBecomesLocalMidnightOfSameDateWestOfUtc() {
        // 2026-12-24T00:00-05:00 == 2026-12-24T05:00Z (not Dec 23, as a naive shift would give)
        assertEquals(1798088400000L, AllDayTime.utcMidnightToLocal(DEC_24_UTC_MIDNIGHT, NEW_YORK));
    }

    @Test
    public void roundTripsBackToUtcMidnight() {
        for (TimeZone zone : new TimeZone[]{INDIA, NEW_YORK, TimeZone.getTimeZone("UTC")}) {
            long local = AllDayTime.utcMidnightToLocal(DEC_24_UTC_MIDNIGHT, zone);
            assertEquals(zone.getID(), DEC_24_UTC_MIDNIGHT, AllDayTime.localToUtcMidnight(local, zone));
            long localEnd = AllDayTime.utcMidnightToLocal(DEC_25_UTC_MIDNIGHT, zone);
            assertEquals(zone.getID(), DEC_25_UTC_MIDNIGHT, AllDayTime.localToUtcMidnight(localEnd, zone));
        }
    }

    @Test
    public void anyTimeOnALocalDateMapsToThatDatesUtcMidnight() {
        // 2026-12-24T23:59+05:30 is still Dec 24 locally.
        long lateEvening = 1798050600000L + (23 * 60 + 59) * 60_000L;
        assertEquals(DEC_24_UTC_MIDNIGHT, AllDayTime.localToUtcMidnight(lateEvening, INDIA));
    }
}
